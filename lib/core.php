<?php
// All business rules. Every function checks the caller's role itself.
declare(strict_types=1);
date_default_timezone_set('Asia/Kolkata');

const BRANDS = ['Valencia', 'Bounce', 'Crunzzo'];
const ROLES = ['admin', 'sales', 'inventory'];
const METHODS = ['cash', 'upi', 'bank', 'cheque'];

class AppError extends RuntimeException {
    public function __construct(string $message, int $http = 422) { parent::__construct($message, $http); }
}

function connect(array $cfg): PDO {
    return new PDO($cfg['dsn'], $cfg['user'], $cfg['pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::MYSQL_ATTR_INIT_COMMAND => "SET SESSION sql_mode='STRICT_ALL_TABLES'",
    ]);
}

function install(PDO $db): void {
    $sql = preg_replace('/^--.*$/m', '', file_get_contents(__DIR__ . '/schema.sql'));
    foreach (array_filter(array_map('trim', explode(';', $sql))) as $statement) $db->exec($statement);
}

function run(PDO $db, string $sql, array $args = []): PDOStatement {
    $st = $db->prepare($sql);
    $st->execute($args);
    return $st;
}

function tx(PDO $db, callable $f): mixed {
    $db->beginTransaction();
    try { $out = $f(); $db->commit(); return $out; }
    catch (Throwable $e) { $db->rollBack(); throw $e; }
}

// ---- input ----
function need(array $u, string ...$roles): void {
    if (!in_array($u['role'], $roles, true)) throw new AppError('You are not allowed to do this.', 403);
}
function text(array $in, string $key, string $label, int $max, bool $required = true): string {
    $v = $in[$key] ?? '';
    if (!is_string($v)) throw new AppError("$label is not valid.");
    $v = trim($v);
    if ($required && $v === '') throw new AppError("$label is required.");
    if (mb_strlen($v) > $max) throw new AppError("$label is too long.");
    return $v;
}
function whole(mixed $v, string $label, int $min, int $max = 1000000000): int {
    if (!is_int($v) && !(is_string($v) && preg_match('/^-?\d+$/', $v))) throw new AppError("$label must be a whole number.");
    $v = (int)$v;
    if ($v < $min || $v > $max) throw new AppError("$label is out of range.");
    return $v;
}

// ---- people ----
function userSave(PDO $db, array $u, array $in): int {
    need($u, 'admin');
    $id = (int)($in['id'] ?? 0);
    $name = text($in, 'name', 'Name', 100);
    $username = strtolower(text($in, 'username', 'Username or email', 100));
    $role = $in['role'] ?? '';
    if (!in_array($role, ROLES, true)) throw new AppError('Choose a role.');
    $password = (string)($in['password'] ?? '');
    if ((!$id || $password !== '') && strlen($password) < 8) throw new AppError('Password needs at least 8 characters.');
    $active = ($in['active'] ?? true) ? 1 : 0;

    return tx($db, function () use ($db, $id, $name, $username, $role, $password, $active) {
        $admins = run($db, "SELECT id FROM users WHERE role='admin' AND active=1 FOR UPDATE")->fetchAll(PDO::FETCH_COLUMN);
        if ($id && ($role !== 'admin' || !$active) && $admins === [$id]) throw new AppError('This is the only admin. Add another admin first.');
        try {
            if (!$id) {
                run($db, 'INSERT INTO users (name,username,password_hash,role,active) VALUES (?,?,?,?,?)',
                    [$name, $username, password_hash($password, PASSWORD_DEFAULT), $role, $active]);
                return (int)$db->lastInsertId();
            }
            run($db, 'UPDATE users SET name=?, username=?, role=?, active=? WHERE id=?', [$name, $username, $role, $active, $id]);
        } catch (PDOException $e) {
            if ($e->getCode() === '23000') throw new AppError('That username is already taken.');
            throw $e;
        }
        if ($password !== '') run($db, 'UPDATE users SET password_hash=? WHERE id=?', [password_hash($password, PASSWORD_DEFAULT), $id]);
        return $id;
    });
}

function createFirstAdmin(PDO $db, array $in): int {
    if ((int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn() > 0) throw new AppError('Setup is already done.', 403);
    return userSave($db, ['role' => 'admin'], ['id' => 0, 'role' => 'admin', 'active' => true] + array_diff_key($in, ['id' => 0]));
}

function usersList(PDO $db, array $u): array {
    need($u, 'admin');
    return $db->query('SELECT id,name,username,role,active FROM users ORDER BY active DESC, name')->fetchAll();
}

function login(PDO $db, array $in, string $ip): array {
    $username = strtolower(text($in, 'username', 'Username or email', 100));
    $recent = 'at > NOW() - INTERVAL 15 MINUTE';
    $pair = (int)run($db, "SELECT COUNT(*) FROM login_fails WHERE ip=? AND username=? AND $recent", [$ip, $username])->fetchColumn();
    $all  = (int)run($db, "SELECT COUNT(*) FROM login_fails WHERE ip=? AND $recent", [$ip])->fetchColumn();
    if ($pair >= 5 || $all >= 30) throw new AppError('Too many wrong tries. Wait 15 minutes.', 429);
    $user = run($db, 'SELECT * FROM users WHERE username=? AND active=1', [$username])->fetch();
    if (!$user || !password_verify((string)($in['password'] ?? ''), $user['password_hash'])) {
        run($db, 'INSERT INTO login_fails (username,ip) VALUES (?,?)', [$username, $ip]);
        throw new AppError('Wrong username or password.', 401);
    }
    run($db, 'DELETE FROM login_fails WHERE (ip=? AND username=?) OR at < NOW() - INTERVAL 1 DAY', [$ip, $username]);
    return $user;
}

// ---- items and stock ----
function itemsList(PDO $db, array $u): array {
    $where = $u['role'] === 'sales' ? 'WHERE active=1' : '';
    return $db->query("SELECT * FROM items $where ORDER BY active DESC, brand, name")->fetchAll();
}

function logStock(PDO $db, int $item, array $u, int $delta, string $reason): void {
    run($db, 'INSERT INTO stock_log (item_id,user_id,delta,reason) VALUES (?,?,?,?)', [$item, $u['id'], $delta, $reason]);
}

function itemSave(PDO $db, array $u, array $in): int {
    need($u, 'admin', 'inventory');
    $id = (int)($in['id'] ?? 0);
    $brand = $in['brand'] ?? '';
    if (!in_array($brand, BRANDS, true)) throw new AppError('Choose a brand.');
    $row = [
        $brand,
        text($in, 'name', 'Item name', 150),
        text($in, 'sku', 'Item code', 60),
        text($in, 'unit', 'Unit', 20),
        whole($in['gst_bp'] ?? null, 'GST %', 0, 10000),
        whole($in['low_level'] ?? null, 'Low stock alert level', 0),
        ($in['active'] ?? true) ? 1 : 0,
    ];
    $opening = $id ? 0 : whole($in['stock'] ?? 0, 'Opening stock', 0);
    return tx($db, function () use ($db, $u, $id, $row, $opening) {
        try {
            if ($id) {
                run($db, 'UPDATE items SET brand=?,name=?,sku=?,unit=?,gst_bp=?,low_level=?,active=? WHERE id=?', [...$row, $id]);
                return $id;
            }
            run($db, 'INSERT INTO items (brand,name,sku,unit,gst_bp,low_level,active,stock) VALUES (?,?,?,?,?,?,?,?)', [...$row, $opening]);
        } catch (PDOException $e) {
            if ($e->getCode() === '23000') throw new AppError('That item code is already used.');
            throw $e;
        }
        $new = (int)$db->lastInsertId();
        if ($opening) logStock($db, $new, $u, $opening, 'Opening stock');
        return $new;
    });
}

function stockAdjust(PDO $db, array $u, int $itemId, mixed $delta, string $reason): void {
    need($u, 'admin', 'inventory');
    $delta = whole($delta, 'Quantity', -1000000000);
    if ($delta === 0) throw new AppError('Enter a quantity.');
    $reason = text(['r' => $reason], 'r', 'Reason', 200);
    tx($db, function () use ($db, $u, $itemId, $delta, $reason) {
        $done = run($db, 'UPDATE items SET stock=stock+? WHERE id=? AND stock+?>=0', [$delta, $itemId, $delta])->rowCount();
        if (!$done) throw new AppError('Stock cannot go below zero.');
        logStock($db, $itemId, $u, $delta, $reason);
    });
}

function stockLog(PDO $db, array $u): array {
    need($u, 'admin', 'inventory');
    return $db->query('SELECT l.id, i.name AS item, p.name AS who, l.delta, l.reason, UNIX_TIMESTAMP(l.created_at) AS at
        FROM stock_log l JOIN items i ON i.id=l.item_id JOIN users p ON p.id=l.user_id ORDER BY l.id DESC LIMIT 200')->fetchAll();
}

// ---- sale requests ----
function requestCreate(PDO $db, array $u, array $in): int {
    need($u, 'admin', 'sales');
    $name = text($in, 'customer_name', 'Customer name', 150);
    $phone = text($in, 'phone', 'Phone', 20);
    if (!preg_match('/^\+?[0-9 \-]{7,20}$/', $phone)) throw new AppError('Enter a valid phone number.');
    $address = text($in, 'address', 'Address', 300);
    $gstin = strtoupper(text($in, 'gstin', 'GSTIN', 20, false));
    $due = text($in, 'due_date', 'Due date', 10, false);
    if ($due !== '' && (DateTime::createFromFormat('!Y-m-d', $due) ?: new DateTime('@0'))->format('Y-m-d') !== $due) {
        throw new AppError('Due date is not valid.');
    }
    $lines = $in['lines'] ?? [];
    if (!is_array($lines) || !$lines || count($lines) > 100) throw new AppError('Add at least one item.');

    return tx($db, function () use ($db, $u, $name, $phone, $address, $gstin, $due, $lines) {
        run($db, 'INSERT INTO requests (sales_id,customer_name,phone,address,gstin,due_date) VALUES (?,?,?,?,?,?)',
            [$u['id'], $name, $phone, $address, $gstin, $due ?: null]);
        $id = (int)$db->lastInsertId();
        foreach ($lines as $line) {
            $item = run($db, 'SELECT * FROM items WHERE id=? AND active=1', [(int)($line['item_id'] ?? 0)])->fetch();
            if (!$item) throw new AppError('One of the items is no longer available.');
            run($db, 'INSERT INTO request_lines (request_id,item_id,item_name,brand,unit,qty,rate,gst_bp) VALUES (?,?,?,?,?,?,?,?)', [
                $id, $item['id'], $item['name'], $item['brand'], $item['unit'],
                whole($line['qty'] ?? null, 'Quantity', 1, 1000000),
                whole($line['rate'] ?? null, 'Rate', 1, 1000000000),
                $item['gst_bp'],
            ]);
        }
        return $id;
    });
}

function requestDecide(PDO $db, array $u, int $id, string $status, string $reason = ''): void {
    if (!in_array($status, ['approved', 'rejected', 'cancelled'], true)) throw new AppError('Unknown action.');
    $status === 'cancelled' ? need($u, 'admin', 'sales') : need($u, 'admin', 'inventory');
    $reason = text(['r' => $reason], 'r', 'Reason', 300, $status === 'rejected');

    tx($db, function () use ($db, $u, $id, $status, $reason) {
        $req = run($db, 'SELECT * FROM requests WHERE id=? FOR UPDATE', [$id])->fetch();
        if (!$req) throw new AppError('Request not found.', 404);
        if ($u['role'] === 'sales' && $req['sales_id'] !== $u['id']) throw new AppError('This is not your request.', 403);
        if ($req['status'] !== 'pending') throw new AppError("This request is already {$req['status']}.", 409);

        $invoice = null;
        if ($status === 'approved') {
            // Summed per item and locked in id order, so two approvals cannot deadlock or oversell.
            $need = run($db, 'SELECT item_id, MAX(item_name) AS name, CAST(SUM(qty) AS SIGNED) AS qty FROM request_lines
                WHERE request_id=? GROUP BY item_id ORDER BY item_id', [$id])->fetchAll();
            foreach ($need as $n) {
                $done = run($db, 'UPDATE items SET stock=stock-? WHERE id=? AND stock>=?', [$n['qty'], $n['item_id'], $n['qty']])->rowCount();
                if (!$done) {
                    $have = run($db, 'SELECT stock FROM items WHERE id=?', [$n['item_id']])->fetchColumn();
                    throw new AppError("Not enough {$n['name']}: needs {$n['qty']}, in stock $have.", 409);
                }
                logStock($db, $n['item_id'], $u, -$n['qty'], "Sale request #$id");
            }
            $db->exec("UPDATE settings SET v=LAST_INSERT_ID(CAST(v AS UNSIGNED)+1) WHERE k='invoice_no'");
            $invoice = (int)$db->lastInsertId();
        }
        run($db, 'UPDATE requests SET status=?, reason=?, decided_by=?, decided_at=NOW(), invoice_no=? WHERE id=?',
            [$status, $reason, $u['id'], $invoice, $id]);
    });
}

function paymentAdd(PDO $db, array $u, int $id, mixed $amount, string $method): void {
    need($u, 'admin', 'sales');
    $amount = whole($amount, 'Amount', 1, 100000000000);
    if (!in_array($method, METHODS, true)) throw new AppError('Choose how it was paid.');
    tx($db, function () use ($db, $u, $id, $amount, $method) {
        $req = run($db, 'SELECT * FROM requests WHERE id=? FOR UPDATE', [$id])->fetch();
        if (!$req) throw new AppError('Sale not found.', 404);
        if ($u['role'] === 'sales' && $req['sales_id'] !== $u['id']) throw new AppError('This is not your sale.', 403);
        if ($req['status'] !== 'approved') throw new AppError('Payments are for approved sales only.');
        $total = 0;
        foreach (run($db, 'SELECT qty,rate,gst_bp FROM request_lines WHERE request_id=?', [$id]) as $l) {
            $total += array_sum(lineMoney($l));
        }
        $paid = (int)run($db, 'SELECT COALESCE(SUM(amount),0) FROM payments WHERE request_id=? FOR UPDATE', [$id])->fetchColumn();
        if ($amount > $total - $paid) throw new AppError('That is more than the amount owed.');
        run($db, 'INSERT INTO payments (request_id,amount,method,by_id) VALUES (?,?,?,?)', [$id, $amount, $method, $u['id']]);
    });
}

/** [amount before tax, tax] in paise */
function lineMoney(array $l): array {
    $amount = $l['qty'] * $l['rate'];
    return [$amount, (int)round($amount * $l['gst_bp'] / 10000)];
}

// ponytail: returns every request with its lines; add paging when there are thousands.
function requestsList(PDO $db, array $u): array {
    $mine = $u['role'] === 'sales';
    $rows = run($db, 'SELECT r.*, UNIX_TIMESTAMP(r.created_at) AS created, UNIX_TIMESTAMP(r.decided_at) AS decided,
            s.name AS sales_name, d.name AS decided_name
        FROM requests r JOIN users s ON s.id=r.sales_id LEFT JOIN users d ON d.id=r.decided_by '
        . ($mine ? 'WHERE r.sales_id=? ' : '') . 'ORDER BY r.id DESC', $mine ? [$u['id']] : [])->fetchAll();
    $lines = $pays = [];
    $scope = $mine ? ' JOIN requests r ON r.id=x.request_id AND r.sales_id=' . (int)$u['id'] : '';
    foreach ($db->query("SELECT x.* FROM request_lines x$scope ORDER BY x.id") as $l) $lines[$l['request_id']][] = $l;
    foreach ($db->query("SELECT x.id,x.request_id,x.amount,x.method,UNIX_TIMESTAMP(x.created_at) AS at FROM payments x$scope ORDER BY x.id") as $p) $pays[$p['request_id']][] = $p;

    foreach ($rows as &$r) {
        unset($r['created_at'], $r['decided_at']);
        $r['lines'] = $lines[$r['id']] ?? [];
        $r['payments'] = $pays[$r['id']] ?? [];
        $r['subtotal'] = $r['tax'] = 0;
        foreach ($r['lines'] as $l) { [$a, $t] = lineMoney($l); $r['subtotal'] += $a; $r['tax'] += $t; }
        $r['total'] = $r['subtotal'] + $r['tax'];
        $r['paid'] = array_sum(array_column($r['payments'], 'amount'));
        $approved = $r['status'] === 'approved';
        $r['balance'] = $approved ? $r['total'] - $r['paid'] : 0;
        $r['pay_status'] = !$approved ? '' : ($r['balance'] === 0 ? 'paid'
            : ($r['due_date'] && $r['due_date'] < date('Y-m-d') ? 'overdue' : ($r['paid'] ? 'part paid' : 'unpaid')));
    }
    return $rows;
}

function stats(PDO $db, array $u): array {
    $all = requestsList($db, $u);
    $approved = array_values(array_filter($all, fn($r) => $r['status'] === 'approved'));
    $low = $db->query('SELECT id,brand,name,unit,stock,low_level FROM items WHERE active=1 AND stock<=low_level ORDER BY stock')->fetchAll();
    $out = [
        'pending' => count(array_filter($all, fn($r) => $r['status'] === 'pending')),
        'approved_count' => count($approved),
        'low_stock' => $u['role'] === 'sales' ? [] : $low,
    ];
    if ($u['role'] === 'inventory') return $out;
    $brands = array_fill_keys(BRANDS, 0);
    $people = [];
    foreach ($approved as $r) {
        foreach ($r['lines'] as $l) $brands[$l['brand']] += array_sum(lineMoney($l));
        $people[$r['sales_name']] = ($people[$r['sales_name']] ?? 0) + $r['total'];
    }
    arsort($people);
    return $out + [
        'sales_total' => array_sum(array_column($approved, 'total')),
        'outstanding' => array_sum(array_column($approved, 'balance')),
        'by_brand' => $brands,
        'by_person' => $people,
    ];
}

// ---- company details printed on invoices ----
function settingsGet(PDO $db): array {
    $set = $db->query("SELECT k,v FROM settings WHERE k IN ('company','address','gstin')")->fetchAll(PDO::FETCH_KEY_PAIR);
    return $set + ['company' => '', 'address' => '', 'gstin' => ''];
}

function settingsSave(PDO $db, array $u, array $in): void {
    need($u, 'admin');
    $set = [
        'company' => text($in, 'company', 'Company name', 150),
        'address' => text($in, 'address', 'Address', 300, false),
        'gstin' => strtoupper(text($in, 'gstin', 'GSTIN', 20, false)),
    ];
    foreach ($set as $k => $v) run($db, 'INSERT INTO settings (k,v) VALUES (?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)', [$k, $v]);
}
