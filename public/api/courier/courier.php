<?php
/**
 * Courier API — Unified endpoint for courier operations
 * 
 * POST actions: save_settings, create_order, track, cancel, test_connection, get_locations
 * GET: Returns courier settings (admin only)
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/CourierManager.php';

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

// ─── GET: Retrieve courier settings ───
if ($method === 'GET') {
    requireAdmin(['admin', 'moderator']);
    
    $manager = new CourierManager($pdo);
    $settings = $manager->getSettings();
    
    // Ensure all courier types are always returned (even if not in DB yet)
    $allCouriers = ['pathao', 'steadfast', 'redx'];
    
    // Mask sensitive credentials
    $masked = [];
    foreach ($allCouriers as $name) {
        $config = $settings[$name] ?? ['enabled' => false, 'is_default' => false, 'credentials' => []];
        $creds = $config['credentials'] ?? [];
        $maskedCreds = [];
        foreach ($creds as $key => $value) {
            if (in_array($key, ['client_secret', 'password', 'secret_key', 'app_secret', 'api_token', 'api_key', 'client_id'], true)) {
                $maskedCreds[$key] = $value ? str_repeat('•', 8) : '';
            } else {
                $maskedCreds[$key] = $value;
            }
        }
        $masked[$name] = [
            'enabled' => $config['enabled'] ?? false,
            'is_default' => $config['is_default'] ?? false,
            'credentials' => $maskedCreds,
        ];
    }
    
    jsonResponse(['success' => true, 'data' => $masked]);
}

// ─── POST: Courier operations ───
if ($method === 'POST') {
    $data = getInput();
    $action = $data['action'] ?? '';
    
    switch ($action) {
        case 'save_settings':
            requireAdmin(['admin', 'moderator']);
            $courierName = sanitize($data['courier_name'] ?? '', 50);
            $credentials = $data['credentials'] ?? [];
            $enabled = (bool)($data['enabled'] ?? false);
            $isDefault = (bool)($data['is_default'] ?? false);
            
            if (!$courierName) logAndError('courier_name is required', 400);
            if (!in_array($courierName, ['pathao', 'steadfast', 'redx', 'bkash'])) {
                logAndError('Invalid courier/payment name', 400);
            }

            // For updates, preserve existing secrets if masked values sent
            $manager = new CourierManager($pdo);
            $existing = $manager->getSettings()[$courierName]['credentials'] ?? [];
            foreach ($credentials as $key => $value) {
                if ($value === str_repeat('•', 8) && !empty($existing[$key])) {
                    $credentials[$key] = $existing[$key];
                }
            }
            
            if ($manager->saveSettings($courierName, $credentials, $enabled, $isDefault)) {
                serverLog("Courier settings saved: $courierName");
                jsonResponse(['success' => true, 'message' => 'Settings saved']);
            } else {
                logAndError('Failed to save settings', 500);
            }
            break;

        case 'test_connection':
            requireAdmin(['admin', 'moderator']);
            $courierName = sanitize($data['courier_name'] ?? '', 50);
            
            $manager = new CourierManager($pdo);
            $courier = $manager->getCourier($courierName);
            
            if (!$courier) {
                // Try to instantiate directly with provided or stored credentials even if not enabled
                $settings = $manager->getSettings();
                $config = $settings[$courierName] ?? null;
                if (!$config || empty($config['credentials'])) {
                    logAndError("'$courierName' is not configured. Save the credentials first, then test.", 400);
                }
                // Temporarily create courier instance for testing
                try {
                    if ($courierName === 'pathao') {
                        require_once __DIR__ . '/PathaoCourier.php';
                        $courier = new PathaoCourier($pdo, $config['credentials']);
                    } elseif ($courierName === 'steadfast') {
                        require_once __DIR__ . '/SteadfastCourier.php';
                        $courier = new SteadfastCourier($config['credentials']);
                    } elseif ($courierName === 'redx') {
                        require_once __DIR__ . '/RedXCourier.php';
                        $courier = new RedXCourier($config['credentials']);
                    } else {
                        logAndError("Unknown courier: $courierName", 400);
                    }
                } catch (Exception $e) {
                    jsonResponse(['success' => false, 'error' => 'Could not create the courier: ' . $e->getMessage()], 400);
                }
            }
            
            try {
                if ($courierName === 'pathao') {
                    $stores = $courier->getStores();
                    $storeList = isset($stores['data']) ? $stores['data'] : (is_array($stores) ? $stores : []);
                    $storeInfo = '';
                    if (!empty($storeList)) {
                        $firstStore = is_array($storeList[0] ?? null) ? $storeList[0] : $storeList;
                        $storeId = $firstStore['store_id'] ?? $firstStore['id'] ?? '';
                        $storeName = $firstStore['store_name'] ?? $firstStore['name'] ?? '';
                        $storeInfo = $storeId ? " — Store ID: $storeId ($storeName)" : '';
                    }
                    jsonResponse(['success' => true, 'message' => 'Pathao connected!' . $storeInfo, 'data' => ['stores' => $stores]]);
                } elseif ($courierName === 'steadfast') {
                    $balance = $courier->getBalance();
                    jsonResponse(['success' => true, 'message' => 'Steadfast connected!', 'data' => $balance]);
                } elseif ($courierName === 'redx') {
                    $stores = $courier->getStores();
                    jsonResponse(['success' => true, 'message' => 'RedX connected!', 'data' => ['stores' => $stores]]);
                }
            } catch (Exception $e) {
                $errMsg = $e->getMessage();
                // Add helpful hints for common Pathao errors
                if ($courierName === 'pathao') {
                    if (strpos($errMsg, '401') !== false || strpos($errMsg, 'Unauthorized') !== false) {
                        $errMsg .= ' — the Client ID, Secret, Username or Password may be wrong.';
                    } elseif (strpos($errMsg, 'Could not resolve') !== false || strpos($errMsg, 'curl') !== false) {
                        $errMsg .= ' — check the Base URL. Production: https://api-hermes.pathao.com/aladdin/api/v1';
                    }
                }
                jsonResponse(['success' => false, 'error' => $errMsg], 400);
            }
            break;

        case 'create_order':
            requireAdmin(['admin', 'moderator']);
            $courierName = sanitize($data['courier_name'] ?? '', 50);
            $orderData = $data['order_data'] ?? [];
            
            $manager = new CourierManager($pdo);
            $courier = $courierName ? $manager->getCourier($courierName) : $manager->getDefaultCourier();
            $actualName = $courierName ?: $manager->getDefaultCourierName();
            
            if (!$courier) {
                logAndError('No courier configured', 400);
            }

            // Auto-inject store_id and defaults for Pathao from saved credentials
            if ($actualName === 'pathao') {
                $settings = $manager->getSettings();
                $pathaoCreds = $settings['pathao']['credentials'] ?? [];
                if (empty($orderData['store_id']) && !empty($pathaoCreds['store_id'])) {
                    $orderData['store_id'] = intval($pathaoCreds['store_id']);
                }
                // Set Pathao defaults if not provided
                if (empty($orderData['delivery_type'])) $orderData['delivery_type'] = 48; // Normal delivery
                if (empty($orderData['item_type'])) $orderData['item_type'] = 2; // Parcel
                if (empty($orderData['item_quantity'])) $orderData['item_quantity'] = 1;
                if (empty($orderData['item_weight'])) $orderData['item_weight'] = 0.5;
                if (empty($orderData['recipient_city'])) $orderData['recipient_city'] = 1; // Dhaka default
                if (empty($orderData['recipient_zone'])) $orderData['recipient_zone'] = 1; // Default zone
                // Map amount_to_collect from cod_amount if not set
                if (empty($orderData['amount_to_collect']) && isset($orderData['cod_amount'])) {
                    $orderData['amount_to_collect'] = floatval($orderData['cod_amount']);
                }
                // Ensure merchant_order_id
                if (empty($orderData['merchant_order_id']) && !empty($data['order_id'])) {
                    $orderData['merchant_order_id'] = $data['order_id'];
                }
            }
            
            try {
                $result = $courier->createDeliveryOrder($orderData);
                
                // Update order with courier info
                if (!empty($data['order_id'])) {
                    $consignmentId = $result['consignment_id'] ?? '';
                    $trackingCode = $result['tracking_code'] ?? $consignmentId;
                    
                    $pdo->prepare("UPDATE orders SET courier_name = ?, tracking_number = ? WHERE order_id = ?")
                        ->execute([$actualName, $consignmentId, $data['order_id']]);
                    
                    // Store in courier_orders table
                    $pdo->prepare("INSERT INTO courier_orders (order_id, courier_name, consignment_id, tracking_code, status, raw_response) VALUES (?, ?, ?, ?, 'pending', ?)")
                        ->execute([
                            $data['order_id'],
                            $actualName,
                            $consignmentId,
                            $trackingCode,
                            json_encode($result['raw'] ?? []),
                        ]);
                }
                
                serverLog("Courier order created via $actualName for order: " . ($data['order_id'] ?? 'unknown'));
                jsonResponse(['success' => true, 'data' => $result]);
            } catch (Exception $e) {
                serverLog("Courier order failed: " . $e->getMessage(), 'ERROR');
                jsonResponse(['success' => false, 'error' => $e->getMessage()], 400);
            }
            break;

        case 'track':
            requireAdmin(['admin', 'moderator']);
            $courierName = sanitize($data['courier_name'] ?? '', 50);
            $consignmentId = sanitize($data['consignment_id'] ?? '', 100);
            
            if (!$consignmentId) logAndError('consignment_id required', 400);
            
            $manager = new CourierManager($pdo);
            $courier = $manager->getCourier($courierName);
            
            if (!$courier) logAndError("Courier '$courierName' not available", 400);
            
            try {
                $status = $courier->trackParcel($consignmentId);
                
                // Update courier_orders table
                $statusValue = $status['delivery_status'] ?? $status['status'] ?? $status['order_status'] ?? 'unknown';
                $pdo->prepare("UPDATE courier_orders SET status = ?, last_update = NOW(), raw_response = ? WHERE consignment_id = ?")
                    ->execute([$statusValue, json_encode($status), $consignmentId]);
                
                jsonResponse(['success' => true, 'data' => $status]);
            } catch (Exception $e) {
                jsonResponse(['success' => false, 'error' => $e->getMessage()], 400);
            }
            break;

        case 'cancel':
            requireAdmin(['admin', 'moderator']);
            $courierName = sanitize($data['courier_name'] ?? '', 50);
            $consignmentId = sanitize($data['consignment_id'] ?? '', 100);
            
            $manager = new CourierManager($pdo);
            $courier = $manager->getCourier($courierName);
            
            if (!$courier) logAndError("Courier '$courierName' not available", 400);
            
            try {
                $result = $courier->cancelDelivery($consignmentId);
                
                $pdo->prepare("UPDATE courier_orders SET status = 'cancelled' WHERE consignment_id = ?")
                    ->execute([$consignmentId]);
                
                jsonResponse(['success' => true, 'data' => $result]);
            } catch (Exception $e) {
                jsonResponse(['success' => false, 'error' => $e->getMessage()], 400);
            }
            break;

        case 'fraud_check':
            requireAdmin(['admin', 'moderator']);
            $phone = sanitize($data['phone'] ?? '', 20);
            if (!$phone) logAndError('Phone number is required', 400);

            // The orders list asks for every phone on the page; a courier's
            // history barely moves within hours, so answer repeats from cache.
            require_once __DIR__ . '/../middleware/cache.php';
            $fraudCacheKey = 'fraud_check:' . preg_replace('/\D/', '', $phone);
            if (empty($data['refresh'])) {
                $cachedFraud = cacheGet($fraudCacheKey);
                if (is_array($cachedFraud)) jsonResponse(['success' => true, 'data' => $cachedFraud, 'cached' => true]);
            }

            $results = [];
            $manager = new CourierManager($pdo);
            $settings = $manager->getSettings();
            
            // Steadfast fraud check
            if (!empty($settings['steadfast']['credentials']['api_key'])) {
                try {
                    require_once __DIR__ . '/SteadfastCourier.php';
                    $sf = new SteadfastCourier($settings['steadfast']['credentials']);
                    $sfData = $sf->fraudCheck($phone);
                    $d = $sfData['data'] ?? $sfData;
                    $delivered = intval($d['delivery_count'] ?? $d['total_delivered'] ?? $d['delivered'] ?? 0);
                    $returned = intval($d['return_count'] ?? $d['total_return'] ?? $d['returned'] ?? 0);
                    $partial = intval($d['partial_delivered_count'] ?? $d['partial'] ?? 0);
                    $cancelled = intval($d['cancelled_count'] ?? $d['cancelled'] ?? 0);
                    $total = intval($d['total_parcels'] ?? $d['total_parcel'] ?? $d['total_count'] ?? 0) ?: ($delivered + $returned + $partial + $cancelled);
                    $flagged = ($d['fraud_status'] ?? 0) == 1 || !empty($d['is_fraud']) || !empty($d['flagged']);
                    
                    $results[] = [
                        'source' => 'steadfast',
                        'available' => true,
                        'totalDelivered' => $delivered,
                        'totalReturned' => $returned,
                        'totalPartial' => $partial,
                        'totalCancelled' => $cancelled,
                        'totalParcels' => $total,
                        'deliveryRate' => $total > 0 ? round(($delivered / $total) * 100) : 0,
                        'returnRate' => $total > 0 ? round(($returned / $total) * 100) : 0,
                        'flagged' => $flagged,
                    ];
                } catch (Exception $e) {
                    $results[] = [
                        'source' => 'steadfast',
                        'available' => false,
                        'error' => $e->getMessage(),
                        'totalDelivered' => 0, 'totalReturned' => 0, 'totalPartial' => 0,
                        'totalCancelled' => 0, 'totalParcels' => 0,
                        'deliveryRate' => 0, 'returnRate' => 0, 'flagged' => false,
                    ];
                }
            }
            
            // RedX - no public fraud API
            if (!empty($settings['redx']['enabled']) && !empty($settings['redx']['credentials']['api_token'])) {
                $results[] = [
                    'source' => 'redx',
                    'available' => false,
                    'error' => 'RedX has no fraud check API',
                    'totalDelivered' => 0, 'totalReturned' => 0, 'totalPartial' => 0,
                    'totalCancelled' => 0, 'totalParcels' => 0,
                    'deliveryRate' => 0, 'returnRate' => 0, 'flagged' => false,
                ];
            }

            // Pathao — merchant-panel customer rating (a label, no counts). Admin only:
            // the public checkout check in fraud-check.php deliberately does not call it.
            require_once __DIR__ . '/PathaoMerchantRating.php';
            if (PathaoMerchantRating::configured()) {
                $pathao = [
                    'source' => 'pathao',
                    'totalDelivered' => 0, 'totalReturned' => 0, 'totalPartial' => 0,
                    'totalCancelled' => 0, 'totalParcels' => 0,
                    'deliveryRate' => 0, 'returnRate' => 0,
                ];
                try {
                    $rating = (new PathaoMerchantRating($pdo))->rating($phone);
                    $results[] = $pathao + [
                        'available' => true,
                        'rating' => $rating,
                        'flagged' => in_array($rating, ['fraud_customer', 'risky_customer'], true),
                    ];
                } catch (Exception $e) {
                    serverLog('Pathao rating failed: ' . $e->getMessage(), 'WARN');
                    $results[] = $pathao + ['available' => false, 'flagged' => false, 'error' => 'Could not get data from Pathao'];
                }
            } elseif (!empty($settings['pathao']['enabled']) && !empty($settings['pathao']['credentials']['client_id'])) {
                $results[] = [
                    'source' => 'pathao',
                    'available' => false,
                    'error' => 'Pathao customer rating is off (set PATHAO_MERCHANT_USERNAME / PASSWORD in .env)',
                    'totalDelivered' => 0, 'totalReturned' => 0, 'totalPartial' => 0,
                    'totalCancelled' => 0, 'totalParcels' => 0,
                    'deliveryRate' => 0, 'returnRate' => 0, 'flagged' => false,
                ];
            }
            
            // Only complete answers are cached, so a courier outage is retried next time.
            $complete = !array_filter($results, fn($r) => empty($r['available']) && ($r['source'] ?? '') !== 'redx');
            if ($complete) cacheSet($fraudCacheKey, $results, 6 * 3600);
            jsonResponse(['success' => true, 'data' => $results]);
            break;

        case 'get_locations':
            requireAdmin(['admin', 'moderator']);
            $locationType = $data['type'] ?? '';
            $parentId = intval($data['parent_id'] ?? 0);
            
            $manager = new CourierManager($pdo);
            $courier = $manager->getCourier('pathao');
            
            if (!$courier) logAndError('Pathao not configured', 400);
            
            try {
                switch ($locationType) {
                    case 'cities':
                        jsonResponse(['success' => true, 'data' => $courier->getCities()]);
                    case 'zones':
                        jsonResponse(['success' => true, 'data' => $courier->getZones($parentId)]);
                    case 'areas':
                        jsonResponse(['success' => true, 'data' => $courier->getAreas($parentId)]);
                    default:
                        logAndError('Invalid location type', 400);
                }
            } catch (Exception $e) {
                jsonResponse(['success' => false, 'error' => $e->getMessage()], 400);
            }
            break;

        default:
            logAndError('Invalid action', 400);
    }
}

// logAndError is inherited from logger.php via config.php
