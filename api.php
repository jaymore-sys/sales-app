<?php
// The one endpoint: api.php?a=<action>. Reads are GET, writes are POST with a JSON body.
declare(strict_types=1);
require __DIR__ . '/lib/core.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
ini_set('display_errors', '0');

function reply(array $data, int $code = 200): never {
    http_response_code($code);
    echo json_encode($data, JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function signIn(array $user): void {
    session_regenerate_id(true);
    $_SESSION = ['uid' => $user['id'], 'pw' => hash('sha256', $user['password_hash'])];
}

function publicUser(array $u): array {
    return ['id' => $u['id'], 'name' => $u['name'], 'username' => $u['username'], 'role' => $u['role']];
}

try {
    $action = (string)($_GET['a'] ?? '');
    $reads = ['me', 'users', 'items', 'requests', 'stats', 'stock_log', 'settings'];
    $writes = ['setup', 'login', 'logout', 'user_save', 'item_save', 'stock', 'request_create', 'request_decide', 'payment_add', 'settings_save'];
    if (!in_array($action, [...$reads, ...$writes], true)) reply(['error' => 'Unknown action.'], 404);

    $in = [];
    if (in_array($action, $writes, true)) {
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') reply(['error' => 'Use POST.'], 405);
        // A JSON content type cannot be sent cross-site without a preflight we never answer.
        if (!str_starts_with($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')) reply(['error' => 'Send JSON.'], 415);
        $in = json_decode((string)file_get_contents('php://input', false, null, 0, 200000), true);
        if (!is_array($in)) reply(['error' => 'Send JSON.'], 400);
    }

    // The config sits one level above the web root so it can never be downloaded.
    $file = getenv('SALES_CONFIG') ?: dirname(__DIR__) . '/sales-config.php';
    if (!is_file($file)) reply(['error' => 'The app is not configured yet: sales-config.php is missing.'], 503);
    $config = require $file;
    $db = connect($config);

    ini_set('session.use_strict_mode', '1');
    ini_set('session.gc_maxlifetime', '43200');
    session_name('sales');
    session_set_cookie_params(['path' => '/', 'httponly' => true, 'samesite' => 'Strict',
        'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off']);
    session_start();

    if ($action === 'me' || $action === 'setup') {
        try { $count = (int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn(); }
        catch (PDOException) { install($db); $count = 0; }
    }

    $user = null;
    if (isset($_SESSION['uid'])) {
        $row = run($db, 'SELECT * FROM users WHERE id=? AND active=1', [$_SESSION['uid']])->fetch();
        if ($row && hash_equals($_SESSION['pw'], hash('sha256', $row['password_hash']))) $user = $row;
    }

    if ($action === 'me') reply(['user' => $user ? publicUser($user) : null, 'setup_needed' => $count === 0]);
    if ($action === 'setup') {
        if (!hash_equals((string)$config['setup_key'], (string)($in['key'] ?? ''))) reply(['error' => 'That setup key is not right.'], 403);
        $id = createFirstAdmin($db, $in);
        $user = run($db, 'SELECT * FROM users WHERE id=?', [$id])->fetch();
        signIn($user);
        reply(['user' => publicUser($user)]);
    }
    if ($action === 'login') {
        $user = login($db, $in, $_SERVER['REMOTE_ADDR'] ?? '');
        signIn($user);
        reply(['user' => publicUser($user)]);
    }
    if ($action === 'logout') {
        $_SESSION = [];
        session_destroy();
        reply(['ok' => true]);
    }
    if (!$user) reply(['error' => 'Please sign in again.'], 401);

    // If an admin changed their own password, keep this session signed in.
    if ($action === 'user_save') {
        $id = userSave($db, $user, $in);
        if ($id === $user['id']) signIn(run($db, 'SELECT * FROM users WHERE id=?', [$id])->fetch());
        reply(['id' => $id]);
    }
    session_write_close(); // do not make one person's requests queue behind each other

    reply(match ($action) {
        'users' => ['users' => usersList($db, $user)],
        'items' => ['items' => itemsList($db, $user)],
        'requests' => ['requests' => requestsList($db, $user)],
        'stats' => ['stats' => stats($db, $user)],
        'stock_log' => ['log' => stockLog($db, $user)],
        'settings' => ['settings' => settingsGet($db)],
        'item_save' => ['id' => itemSave($db, $user, $in)],
        'stock' => stockAdjust($db, $user, (int)($in['item_id'] ?? 0), $in['delta'] ?? null, (string)($in['reason'] ?? '')) ?? ['ok' => true],
        'request_create' => ['id' => requestCreate($db, $user, $in)],
        'request_decide' => requestDecide($db, $user, (int)($in['id'] ?? 0), (string)($in['status'] ?? ''), (string)($in['reason'] ?? '')) ?? ['ok' => true],
        'payment_add' => paymentAdd($db, $user, (int)($in['id'] ?? 0), $in['amount'] ?? null, (string)($in['method'] ?? '')) ?? ['ok' => true],
        'settings_save' => settingsSave($db, $user, $in) ?? ['ok' => true],
    });
} catch (AppError $e) {
    reply(['error' => $e->getMessage()], $e->getCode());
} catch (Throwable $e) {
    error_log((string)$e);
    reply(['error' => 'Something went wrong on the server. Try again.'], 500);
}
