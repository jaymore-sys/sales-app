<?php
// Starts its own web server against a throwaway database: php tests/api_test.php
declare(strict_types=1);
require __DIR__ . '/../lib/core.php';

$cfg = ['dsn' => getenv('TEST_DSN') ?: 'mysql:host=127.0.0.1;port=3307;dbname=sales_test;charset=utf8mb4',
        'user' => getenv('TEST_USER') ?: 't', 'pass' => getenv('TEST_PASS') ?: 't', 'setup_key' => 'test-setup-key'];
$db = connect($cfg);
$db->exec('SET FOREIGN_KEY_CHECKS=0');
foreach (['claim_files','claims','login_fails','settings','stock_log','payments','request_lines','requests','items','users'] as $t) $db->exec("DROP TABLE IF EXISTS `$t`");
$file = tempnam(sys_get_temp_dir(), 'cfg');
file_put_contents($file, '<?php return ' . var_export($cfg, true) . ';');
$server = proc_open(['php', '-S', '127.0.0.1:8099', '-t', dirname(__DIR__)], [1 => ['file','/dev/null','w'], 2 => ['file','/dev/null','w']], $pipes,
    null, ['SALES_CONFIG' => $file, 'PHP_CLI_SERVER_WORKERS' => '4', 'PATH' => getenv('PATH')]);
register_shutdown_function(function () use ($server, $file) {
    exec('pkill -P ' . proc_get_status($server)['pid']); proc_terminate($server); unlink($file);
});
usleep(500000);

function handle(string $action, ?array $body, string &$jar, string $type = 'application/json') {
    $h = curl_init("http://127.0.0.1:8099/api.php?a=$action");
    curl_setopt_array($h, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_COOKIE => $jar]);
    if ($body !== null) curl_setopt_array($h, [CURLOPT_POSTFIELDS => json_encode($body), CURLOPT_HTTPHEADER => ["Content-Type: $type"]]);
    return $h;
}
function read($h, string $raw, string &$jar): array {
    $head = substr($raw, 0, curl_getinfo($h, CURLINFO_HEADER_SIZE));
    if (preg_match_all('/^Set-Cookie: (sales=[^;\r]+)/mi', $head, $m)) $jar = end($m[1]);
    return [curl_getinfo($h, CURLINFO_HTTP_CODE), json_decode(substr($raw, strlen($head)), true), $head];
}
function call(string $action, ?array $body, string &$jar, string $type = 'application/json'): array {
    $h = handle($action, $body, $jar, $type);
    return read($h, (string)curl_exec($h), $jar);
}
function check(bool $ok, string $what): void { if (!$ok) { echo "FAIL: $what\n"; exit(1); } echo "ok  $what\n"; }

$admin = $sales = $anon = '';
[$c, $j] = call('me', null, $anon);
check($c === 200 && $j['user'] === null && $j['setup_needed'] === true, 'fresh site asks for setup');
[$c] = call('requests', null, $anon);
check($c === 401, 'logged out is refused');
[$c] = call('setup', ['key'=>'wrong','name'=>'Asha','username'=>'asha','password'=>'password1'], $admin);
check($c === 403, 'wrong setup key refused');
[$c, $j, $head] = call('setup', ['key'=>'test-setup-key','name'=>'Asha','username'=>'asha','password'=>'password1'], $admin);
check($c === 200 && $j['user']['role'] === 'admin' && !isset($j['user']['password_hash']), 'setup creates and signs in the admin');
check(stripos($head, 'HttpOnly') !== false && stripos($head, 'SameSite=Strict') !== false, 'session cookie is locked down');
[$c] = call('setup', ['key'=>'test-setup-key','name'=>'B','username'=>'b','password'=>'password1'], $anon);
check($c === 403, 'setup works only once');
[$c] = call('logout', [], $anon, 'text/plain');
check($c === 415, 'non-JSON posts refused');
[$c] = call('item_save', null, $admin);
check($c === 405, 'writes need POST');
[$c] = call('nope', null, $admin);
check($c === 404, 'unknown action');
$h = curl_init('http://127.0.0.1:8099/api.php?a=login');
curl_setopt_array($h, [CURLOPT_RETURNTRANSFER=>true, CURLOPT_POSTFIELDS=>'{bad', CURLOPT_HTTPHEADER=>['Content-Type: application/json']]);
curl_exec($h);
check(curl_getinfo($h, CURLINFO_HTTP_CODE) === 400, 'broken JSON refused');

[, $j] = call('user_save', ['name'=>'Sam','username'=>'sam','password'=>'password1','role'=>'sales'], $admin);
$samId = $j['id'];
[, $j] = call('item_save', ['brand'=>'Valencia','name'=>'Water 1L','sku'=>'V1','unit'=>'case','gst_bp'=>1800,'low_level'=>1,'stock'=>5], $admin);
$item = $j['id'];
[$c] = call('login', ['username'=>'sam','password'=>'password1'], $sales);
check($c === 200, 'employee can sign in');
[$c] = call('users', null, $sales);
check($c === 403, 'employee cannot list the team');

// bills travel as base64 and come back only to people allowed to see them
$png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUVwAAAABJRU5ErkJggg==';
$big = base64_encode('%PDF-' . str_repeat('a', 2 * 1024 * 1024));
[$c, $j] = call('claim_create', ['category'=>'Food','amount'=>5000,'spent_on'=>date('Y-m-d'),'note'=>'Lunch',
    'files'=>[['name'=>'bill.png','data'=>$png], ['name'=>'big.pdf','data'=>$big]]], $sales);
check($c === 200, 'claim with a 2 MB bill is accepted');
[, $j] = call('claims', null, $sales);
$h = handle('claim_file&id=' . $j['claims'][0]['files'][0]['id'], null, $sales);
[$c, , $head] = read($h, (string)curl_exec($h), $sales);
check($c === 200 && stripos($head, 'Content-Type: image/png') !== false && stripos($head, 'nosniff') !== false, 'bill downloads with its real type');
[$c] = call('claim_file&id=' . $j['claims'][0]['files'][0]['id'], null, $anon);
check($c === 401, 'bill is not public');

// a live database from the previous version gets the new tables, and keeps its people
$db->exec('DROP TABLE claim_files'); $db->exec('DROP TABLE claims');
[, $j] = call('me', null, $admin);
check($j['setup_needed'] === false && $j['user']['role'] === 'admin', 'upgrade keeps the accounts');
[$c, $j] = call('claims', null, $admin);
check($c === 200 && $j['claims'] === [], 'upgrade creates the claim tables');

// two approvals for the last stock at the same moment: exactly one wins
$ids = [];
foreach ([1, 2] as $i) {
    [, $j] = call('request_create', ['customer_name'=>"C$i",'phone'=>'9876543210','address'=>'A','lines'=>[['item_id'=>$item,'qty'=>5,'rate'=>100]]], $sales);
    $ids[] = $j['id'];
}
$multi = curl_multi_init();
$hs = array_map(fn($id) => handle('request_decide', ['id'=>$id,'status'=>'approved'], $admin), $ids);
foreach ($hs as $h) curl_multi_add_handle($multi, $h);
do { curl_multi_exec($multi, $running); curl_multi_select($multi); } while ($running);
$codes = array_map(fn($h) => curl_getinfo($h, CURLINFO_HTTP_CODE), $hs);
sort($codes);
check($codes === [200, 409], 'racing approvals: one succeeds, one is refused (' . implode(',', $codes) . ')');
[, $j] = call('items', null, $admin);
check($j['items'][0]['stock'] === 0, 'stock ends at zero, not below');

call('user_save', ['id'=>$samId,'name'=>'Sam','username'=>'sam','role'=>'sales','active'=>false], $admin);
[$c] = call('requests', null, $sales);
check($c === 401, 'disabled employee is signed out at once');

$x = '';
for ($i = 0; $i < 5; $i++) [$c] = call('login', ['username'=>'asha','password'=>'nope'], $x);
check($c === 401, 'five wrong tries are answered normally');
[$c] = call('login', ['username'=>'asha','password'=>'password1'], $x);
check($c === 429, 'then locked, even with the right password');
[$c] = call('logout', [], $admin);
[$c] = call('requests', null, $admin);
check($c === 401, 'logout ends the session');
echo "ALL PASS\n";
