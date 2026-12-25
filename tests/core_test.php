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
foreach (['claim_files','claims','login_fails','settings','stock_log','payments','request_lines','requests','items','users'] as $t) $db->exec("DROP TABLE IF EXISTS `$t`");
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

// made to order: an order bigger than the stock is still approved, and the rest is owed by production
$over = requestCreate($db, $sales, $req([['item_id'=>$a,'qty'=>1,'rate'=>100]]));
$m = itemSave($db, $inv, ['brand'=>'Valencia','name'=>'Made to order','sku'=>'M1','unit'=>'case','gst_bp'=>0,'stock'=>'','low_level'=>'']);
check(stockOf($db,$m) === 0, 'a product can be added without any stock figures');
$big = requestCreate($db, $sales2, $req([['item_id'=>$m,'qty'=>6,'rate'=>100],['item_id'=>$m,'qty'=>5,'rate'=>100]]));
requestDecide($db, $inv, $big, 'approved');
check(stockOf($db,$m) === -11, 'approved without stock: 11 to produce');
stockAdjust($db, $inv, $m, 4, 'produced');
check(stockOf($db,$m) === -7, 'recording part of the production lowers what is owed');
refused(422, fn() => stockAdjust($db, $inv, $m, -1, 'damaged'), 'cannot remove stock that does not exist');
stockAdjust($db, $inv, $m, 7, 'produced');
check(stockOf($db,$m) === 0, 'production clears the backlog');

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
check($no($r1) === 2 && $no($r2) === 3, 'invoice numbers are consecutive');

$r3 = requestCreate($db, $sales, $req([['item_id'=>$a,'qty'=>1,'rate'=>1]]));
refused(422, fn() => requestDecide($db, $inv, $r3, 'rejected', '  '), 'rejection needs a reason');
refused(403, fn() => requestDecide($db, $sales2, $r3, 'cancelled'), 'cannot cancel another person\'s request');
requestDecide($db, $inv, $r3, 'rejected', 'rate too low');
refused(409, fn() => requestDecide($db, $sales, $r3, 'cancelled'), 'cannot cancel a decided request');
requestDecide($db, $sales, $over, 'cancelled');

$mine = requestsList($db, $sales);
check(count($mine) === 3 && !array_filter($mine, fn($r) => $r['sales_name'] !== 'Sam'), 'sales sees only own requests');
check(count(requestsList($db, $inv)) === 5, 'inventory sees all');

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

check(count(stockLog($db, $inv)) >= 5, 'stock changes are logged');
refused(403, fn() => stockLog($db, $sales), 'sales cannot read the stock log');

// ---- reimbursements ----
$png = base64_encode(base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUVwAAAABJRU5ErkJggg=='));
$claim = fn(array $more = []) => $more + ['category'=>'Fuel','amount'=>45000,'spent_on'=>date('Y-m-d'),'note'=>'Delivery run','files'=>[['name'=>'bill.png','data'=>$png]]];
refused(403, fn() => claimCreate($db, $inv, $claim()), 'inventory cannot claim');
refused(422, fn() => claimCreate($db, $sales, $claim(['files'=>[]])), 'a bill is required');
refused(422, fn() => claimCreate($db, $sales, $claim(['files'=>[['name'=>'x.png','data'=>base64_encode('<script>alert(1)</script>')]]])), 'file type is read from its bytes, not its name');
refused(422, fn() => claimCreate($db, $sales, $claim(['files'=>[['name'=>'a.pdf','data'=>base64_encode('%PDF-' . str_repeat('a', 3 * 1024 * 1024))]]])), 'bill over 3 MB refused');
refused(422, fn() => claimCreate($db, $sales, $claim(['spent_on'=>date('Y-m-d', strtotime('+1 day'))])), 'date cannot be in the future');
refused(422, fn() => claimCreate($db, $sales, $claim(['amount'=>0])), 'amount must be positive');
refused(422, fn() => claimCreate($db, $sales, $claim(['category'=>'Nope'])), 'unknown category');
check((int)$db->query('SELECT COUNT(*) FROM claims')->fetchColumn() === 0, 'refused claims leave nothing behind');
$c1 = claimCreate($db, $sales, $claim());
$list = claimsList($db, $sales);
check(count($list) === 1 && $list[0]['files'][0]['mime'] === 'image/png' && !isset($list[0]['files'][0]['data']), 'claim lists its bill without the bytes');
check(claimsList($db, $sales2) === [] && count(claimsList($db, $admin)) === 1, 'sales sees only own claims, admin all');
refused(403, fn() => claimsList($db, $inv), 'inventory cannot read claims');
$f = $list[0]['files'][0]['id'];
check(claimFile($db, $sales, $f)['data'] === base64_decode($png) && claimFile($db, $admin, $f)['mime'] === 'image/png', 'owner and admin can open the bill');
refused(404, fn() => claimFile($db, $sales2, $f), 'another person cannot open the bill');
refused(403, fn() => claimFile($db, $inv, $f), 'inventory cannot open bills');
refused(403, fn() => claimDecide($db, $sales, $c1, 'approved'), 'cannot approve own claim');
refused(409, fn() => claimDecide($db, $admin, $c1, 'paid'), 'cannot pay before approval');
claimDecide($db, $admin, $c1, 'approved');
refused(409, fn() => claimDecide($db, $admin, $c1, 'approved'), 'cannot approve twice');
refused(409, fn() => claimDecide($db, $sales, $c1, 'cancelled'), 'cannot cancel an approved claim');
claimDecide($db, $admin, $c1, 'paid');
check(claimsList($db, $sales)[0]['status'] === 'paid', 'claim is paid');
$c2 = claimCreate($db, $sales, $claim());
refused(422, fn() => claimDecide($db, $admin, $c2, 'rejected', ''), 'claim rejection needs a reason');
refused(403, fn() => claimDecide($db, $sales2, $c2, 'cancelled'), 'cannot cancel another person\'s claim');
claimDecide($db, $sales, $c2, 'cancelled');

refused(403, fn() => settingsSave($db, $inv, ['company'=>'x']), 'only admin edits company details');
settingsSave($db, $admin, ['company'=>'Valencia','address'=>'Road','gstin'=>'G1']);
check(settingsGet($db)['company'] === 'Valencia', 'company details saved');
echo "ALL PASS\n";
