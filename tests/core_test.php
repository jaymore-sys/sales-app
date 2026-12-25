<?php
// Run against a throwaway database: php tests/core_test.php
declare(strict_types=1);
require __DIR__ . '/../lib/core.php';

$db = connect([
    'dsn'  => getenv('TEST_DSN') ?: 'mysql:host=127.0.0.1;port=3307;dbname=sales_test;charset=utf8mb4',
    'user' => getenv('TEST_USER') ?: 't',
    'pass' => getenv('TEST_PASS') ?: 't',
]);
$db->exec('SET FOREIGN_KEY_CHECKS=0');
foreach (['login_fails','settings','stock_log','payments','request_lines','requests','items','users'] as $t) $db->exec("DROP TABLE IF EXISTS `$t`");
$db->exec('SET FOREIGN_KEY_CHECKS=1');
install($db);

function check(bool $ok, string $what): void { if (!$ok) { echo "FAIL: $what\n"; exit(1); } echo "ok  $what\n"; }
function refused(int $code, callable $f, string $what): void {
    try { $f(); } catch (AppError $e) { check($e->getCode() === $code, "$what ($code, got {$e->getCode()}: {$e->getMessage()})"); return; }
    check(false, "$what (was not refused)");
}
function stockOf(PDO $db, int $id): int { return (int)$db->query("SELECT stock FROM items WHERE id=$id")->fetchColumn(); }
function user(PDO $db, int $id): array { return $db->query("SELECT * FROM users WHERE id=$id")->fetch(); }

$adminId = createFirstAdmin($db, ['name'=>'Asha','username'=>'asha','password'=>'password1']);
$admin = user($db, $adminId);
refused(403, fn() => createFirstAdmin($db, ['name'=>'X','username'=>'x','password'=>'password1']), 'first admin only once');
$sales  = user($db, userSave($db, $admin, ['name'=>'Sam','username'=>'sam','password'=>'password1','role'=>'sales']));
$sales2 = user($db, userSave($db, $admin, ['name'=>'Sia','username'=>'sia','password'=>'password1','role'=>'sales']));
$inv    = user($db, userSave($db, $admin, ['name'=>'Ian','username'=>'ian','password'=>'password1','role'=>'inventory']));
refused(403, fn() => userSave($db, $inv, ['name'=>'n','username'=>'n','password'=>'password1','role'=>'admin']), 'only admin adds employees');
refused(422, fn() => userSave($db, $admin, ['name'=>'n','username'=>'sam','password'=>'password1','role'=>'sales']), 'username is unique');
refused(422, fn() => userSave($db, $admin, ['name'=>'n','username'=>'nn','password'=>'short','role'=>'sales']), 'password needs 8 characters');
refused(422, fn() => userSave($db, $admin, ['id'=>$adminId,'name'=>'Asha','username'=>'asha','role'=>'admin','active'=>false]), 'last admin cannot be disabled');

$item = ['brand'=>'Bounce','name'=>'Bounce 250ml','sku'=>'B250','unit'=>'case','gst_bp'=>1800,'low_level'=>5];
refused(403, fn() => itemSave($db, $sales, $item), 'sales cannot add items');
$a = itemSave($db, $inv, $item + ['stock'=>10]);
$b = itemSave($db, $inv, ['brand'=>'Crunzzo','name'=>'Puffs','sku'=>'C1','unit'=>'box','gst_bp'=>500,'low_level'=>2,'stock'=>3]);
refused(422, fn() => itemSave($db, $inv, ['brand'=>'Pepsi','name'=>'n','sku'=>'z','unit'=>'u','gst_bp'=>0,'low_level'=>0]), 'unknown brand');
itemSave($db, $inv, ['id'=>$a,'stock'=>999] + $item);
check(stockOf($db,$a) === 10, 'editing an item never changes its stock');
refused(422, fn() => stockAdjust($db, $inv, $a, -11, 'count'), 'stock cannot go below zero');
refused(403, fn() => stockAdjust($db, $sales, $a, 1, 'x'), 'sales cannot change stock');

$req = fn(array $lines, array $more = []) => $more + ['customer_name'=>'<script>Ravi</script>','phone'=>'9876543210','address'=>'MG Road','lines'=>$lines];
refused(403, fn() => requestCreate($db, $inv, $req([['item_id'=>$a,'qty'=>1,'rate'=>100]])), 'inventory cannot create sales');
refused(422, fn() => requestCreate($db, $sales, $req([])), 'request needs a line');
refused(422, fn() => requestCreate($db, $sales, $req([['item_id'=>$a,'qty'=>0,'rate'=>100]])), 'quantity must be positive');
refused(422, fn() => requestCreate($db, $sales, $req([['item_id'=>$a,'qty'=>1.5,'rate'=>100]])), 'quantity must be whole');

// two lines of the same item are summed against stock: 6 + 5 > 10
$over = requestCreate($db, $sales, $req([['item_id'=>$a,'qty'=>6,'rate'=>10000],['item_id'=>$a,'qty'=>5,'rate'=>9000],['item_id'=>$b,'qty'=>1,'rate'=>100]]));
refused(409, fn() => requestDecide($db, $inv, $over, 'approved'), 'short stock refuses approval');
check(stockOf($db,$a) === 10 && stockOf($db,$b) === 3, 'nothing deducted when one item is short');
check($db->query("SELECT status FROM requests WHERE id=$over")->fetchColumn() === 'pending', 'short request stays pending');

$r1 = requestCreate($db, $sales, $req([['item_id'=>$a,'qty'=>4,'rate'=>10000],['item_id'=>$b,'qty'=>3,'rate'=>333]], ['due_date'=>'2000-01-01']));
refused(403, fn() => requestDecide($db, $sales, $r1, 'approved'), 'sales cannot approve');
refused(422, fn() => paymentAdd($db, $sales, $r1, 100, 'cash'), 'no payment before approval');
requestDecide($db, $inv, $r1, 'approved');
check(stockOf($db,$a) === 6 && stockOf($db,$b) === 0, 'approval deducts stock');
refused(409, fn() => requestDecide($db, $inv, $r1, 'approved'), 'cannot approve twice');
check(stockOf($db,$a) === 6, 'second approval deducts nothing');

$r2 = requestCreate($db, $sales2, $req([['item_id'=>$a,'qty'=>1,'rate'=>10000]]));
requestDecide($db, $admin, $r2, 'approved');
$no = fn(int $id) => (int)$db->query("SELECT invoice_no FROM requests WHERE id=$id")->fetchColumn();
check($no($r1) === 1 && $no($r2) === 2, 'invoice numbers are consecutive from 1');

$r3 = requestCreate($db, $sales, $req([['item_id'=>$a,'qty'=>1,'rate'=>1]]));
refused(422, fn() => requestDecide($db, $inv, $r3, 'rejected', '  '), 'rejection needs a reason');
refused(403, fn() => requestDecide($db, $sales2, $r3, 'cancelled'), 'cannot cancel another person\'s request');
requestDecide($db, $inv, $r3, 'rejected', 'rate too low');
refused(409, fn() => requestDecide($db, $sales, $r3, 'cancelled'), 'cannot cancel a decided request');
requestDecide($db, $sales, $over, 'cancelled');

$mine = requestsList($db, $sales);
check(count($mine) === 3 && !array_filter($mine, fn($r) => $r['sales_name'] !== 'Sam'), 'sales sees only own requests');
check(count(requestsList($db, $inv)) === 4, 'inventory sees all');

// 4 x 100.00 + 18% = 472.00 ; 3 x 3.33 + 5% = 9.99 + 0.50 (49.95 rounds up) = 10.49
$one = fn(array $u, int $id) => array_values(array_filter(requestsList($db, $u), fn($r) => $r['id'] === $id))[0];
$v = $one($sales, $r1);
check($v['subtotal'] === 40999 && $v['tax'] === 7250 && $v['total'] === 48249, 'totals and GST in paise');
check($v['pay_status'] === 'overdue', 'past due date with balance is overdue');
refused(403, fn() => paymentAdd($db, $sales2, $r1, 100, 'cash'), 'cannot take payment on another\'s sale');
refused(403, fn() => paymentAdd($db, $inv, $r1, 100, 'cash'), 'inventory does not record payments');
refused(422, fn() => paymentAdd($db, $sales, $r1, 48250, 'cash'), 'cannot pay more than owed');
paymentAdd($db, $sales, $r1, 249, 'upi');
check($one($sales,$r1)['balance'] === 48000, 'part payment leaves a balance');
paymentAdd($db, $admin, $r1, 48000, 'cash');
check($one($sales,$r1)['pay_status'] === 'paid', 'paid in full');

$s = stats($db, $admin);
check($s['approved_count'] === 2 && $s['sales_total'] === 48249 + 11800, 'admin totals');
check($s['outstanding'] === 11800, 'outstanding is what is still owed');
check(count($s['low_stock']) === 2, 'items at or below alert level are listed');
check(stats($db, $sales)['sales_total'] === 48249, 'sales totals cover only own sales');
check(count(stockLog($db, $inv)) >= 5, 'stock changes are logged');
refused(403, fn() => stockLog($db, $sales), 'sales cannot read the stock log');

refused(403, fn() => settingsSave($db, $inv, ['company'=>'x']), 'only admin edits company details');
settingsSave($db, $admin, ['company'=>'Valencia','address'=>'Road','gstin'=>'G1']);
check(settingsGet($db)['company'] === 'Valencia', 'company details saved');
echo "ALL PASS\n";
