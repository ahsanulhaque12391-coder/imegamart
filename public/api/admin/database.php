<?php
/**
 * Admin → Database: schema health, additive repair, CHECK TABLE and a
 * read-only, masked data browser with search. Admin role only (moderators
 * and viewers get 403). Repair and table checks are written to the audit log.
 *
 *   GET  ?action=health                      schema vs manifest, server info, per-table status
 *   GET  ?action=tables                      every table with its row count
 *   GET  ?action=rows&table=&q=&page=&perPage=  one page of a table (newest first)
 *   GET  ?action=search&q=                   a term across every table
 *   POST {action: repair}                    add every missing table, column and index
 *   POST {action: autoheal}                  repair only if something is missing (admin panel, once per sign-in)
 *   POST {action: check}                     CHECK TABLE … QUICK on every table
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../utils/order_guard.php';
require_once __DIR__ . '/../utils/schema_health.php';

$admin = requireAdminUser(['admin']);
$adminId = (int) ($admin['id'] ?? 0);
$pdo = getDB();
header('Cache-Control: no-store');

$method = $_SERVER['REQUEST_METHOD'];
$data = $method === 'POST' ? getInput() : [];
$action = strtolower(trim((string) ($data['action'] ?? $_GET['action'] ?? 'health')));

$repairSummary = static function (array $r): string {
    return sprintf('%d added, %d error(s), %d need manual attention', count($r['added']), count($r['errors']), count($r['manual']));
};

try {
    if ($method === 'GET' && $action === 'health') {
        jsonResponse(['success' => true, 'data' => schemaHealth($pdo)]);
    }
    if ($method === 'GET' && $action === 'tables') {
        dbLimitStatementTime($pdo);
        jsonResponse(['success' => true, 'data' => ['tables' => dbBrowserTables($pdo), 'mask' => DB_BROWSER_MASK]]);
    }
    if ($method === 'GET' && $action === 'rows') {
        dbLimitStatementTime($pdo);
        $rows = dbBrowseRows($pdo, (string) ($_GET['table'] ?? ''), (string) ($_GET['q'] ?? ''), (int) ($_GET['page'] ?? 1), (int) ($_GET['perPage'] ?? 25));
        jsonResponse(['success' => true, 'data' => $rows + ['mask' => DB_BROWSER_MASK]]);
    }
    if ($method === 'GET' && $action === 'search') {
        dbLimitStatementTime($pdo);
        jsonResponse(['success' => true, 'data' => dbSearchAll($pdo, (string) ($_GET['q'] ?? '')) + ['mask' => DB_BROWSER_MASK]]);
    }
    if ($method === 'POST' && $action === 'repair') {
        $result = schemaRepair($pdo);
        guardAudit($pdo, $adminId, 'schema_repair', 'database', $repairSummary($result));
        jsonResponse(['success' => true, 'data' => $result]);
    }
    if ($method === 'POST' && $action === 'autoheal') {
        $health = schemaHealth($pdo, false);
        if (!$health['needsRepair']) {
            jsonResponse(['success' => true, 'data' => ['repaired' => false, 'added' => 0, 'remaining' => 0]]);
        }
        $result = schemaRepair($pdo);
        guardAudit($pdo, $adminId, 'schema_autoheal', 'database', $repairSummary($result));
        jsonResponse(['success' => true, 'data' => [
            'repaired' => true,
            'added' => count($result['added']),
            'remaining' => count(schemaMissingItems($result['health'])),
        ]]);
    }
    if ($method === 'POST' && $action === 'check') {
        $checks = dbCheckTables($pdo);
        $bad = count(array_filter($checks, static fn ($c) => !$c['ok']));
        guardAudit($pdo, $adminId, 'schema_check', 'database', sprintf('%d table(s) checked, %d not OK', count($checks), $bad));
        jsonResponse(['success' => true, 'data' => ['tables' => $checks, 'problems' => $bad]]);
    }
    jsonResponse(['success' => false, 'error' => 'Unknown action'], 400);
} catch (InvalidArgumentException $e) {
    jsonResponse(['success' => false, 'error' => $e->getMessage()], 400);
} catch (Throwable $e) {
    serverLog('admin/database ' . $action . ' failed: ' . $e->getMessage(), 'ERROR');
    jsonResponse(['success' => false, 'error' => 'The database operation failed. Details are in the server log.'], 500);
}
