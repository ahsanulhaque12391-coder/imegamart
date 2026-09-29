<?php
/**
 * Smart Cache Layer
 * Priority: Redis → Memcached → File cache
 * Auto-detects available caching backend on shared hosting
 */

class AppCache {
    private static $instance = null;
    private $redis = null;
    private $memcached = null;
    private $fileDir;
    private $driver = 'file'; // redis, memcached, file
    /**
     * Per-installation namespace. The temp dir (and a local Redis/Memcached) can
     * be shared by several sites — a staging and a live copy, or other accounts
     * on a server without per-user /tmp — and un-namespaced keys such as
     * "settings:all" let one install serve another's settings (payment numbers
     * included) for the cache lifetime.
     */
    private $ns;

    /** Short, stable id for this installation: its API directory and database. */
    public static function namespaceFor($apiDir, $dbName) {
        $dir = realpath($apiDir);
        return substr(sha1(($dir !== false ? $dir : $apiDir) . '|' . $dbName), 0, 12);
    }

    private function __construct() {
        $this->ns = self::namespaceFor(dirname(__DIR__), defined('DB_NAME') ? (string) DB_NAME : '');
        $this->fileDir = sys_get_temp_dir() . '/app_cache_' . $this->ns;
        if (!is_dir($this->fileDir)) {
            @mkdir($this->fileDir, 0700, true);
        }

        // Try Redis first
        if (class_exists('Redis')) {
            try {
                $r = new Redis();
                $r->connect('127.0.0.1', 6379, 2);
                $r->ping();
                $this->redis = $r;
                $this->driver = 'redis';
                return;
            } catch (Exception $e) {
                // Redis not available
            }
        }

        // Try Memcached
        if (class_exists('Memcached')) {
            try {
                $m = new Memcached();
                $m->addServer('127.0.0.1', 11211);
                $m->getVersion();
                $this->memcached = $m;
                $this->driver = 'memcached';
                return;
            } catch (Exception $e) {
                // Memcached not available
            }
        }
        // Fallback: file cache
    }

    public static function getInstance() {
        if (self::$instance === null) {
            self::$instance = new self();
        }
        return self::$instance;
    }

    public function getDriver() {
        return $this->driver;
    }

    public function get($key) {
        $key = $this->sanitizeKey($key);

        if ($this->driver === 'redis' && $this->redis) {
            $val = $this->redis->get($key);
            return $val !== false ? json_decode($val, true) : null;
        }

        if ($this->driver === 'memcached' && $this->memcached) {
            $val = $this->memcached->get($key);
            return $val !== false ? $val : null;
        }

        $file = $this->fileDir . '/' . md5($key) . '.cache';
        if (!file_exists($file)) {
            return null;
        }

        $raw = @file_get_contents($file);
        $data = $raw ? json_decode($raw, true) : null;
        if (!$data || ($data['expires'] > 0 && $data['expires'] < time())) {
            @unlink($file);
            return null;
        }
        return isset($data['value']) ? $data['value'] : null;
    }

    public function set($key, $value, $ttl = 300) {
        $key = $this->sanitizeKey($key);
        $ttl = (int) $ttl;

        if ($this->driver === 'redis' && $this->redis) {
            return $this->redis->setex($key, $ttl, json_encode($value, JSON_UNESCAPED_UNICODE));
        }

        if ($this->driver === 'memcached' && $this->memcached) {
            return $this->memcached->set($key, $value, $ttl);
        }

        $file = $this->fileDir . '/' . md5($key) . '.cache';
        $data = array('value' => $value, 'expires' => time() + $ttl, 'key' => $key);
        return @file_put_contents($file, json_encode($data, JSON_UNESCAPED_UNICODE)) !== false;
    }

    public function delete($key) {
        $key = $this->sanitizeKey($key);

        if ($this->driver === 'redis' && $this->redis) {
            return $this->redis->del($key) > 0;
        }

        if ($this->driver === 'memcached' && $this->memcached) {
            return $this->memcached->delete($key);
        }

        $file = $this->fileDir . '/' . md5($key) . '.cache';
        return file_exists($file) ? @unlink($file) : true;
    }

    public function invalidatePrefix($prefix) {
        $count = 0;
        $prefix = $this->sanitizeKey($prefix);

        if ($this->driver === 'redis' && $this->redis) {
            $keys = $this->redis->keys($prefix . '*');
            if ($keys) {
                $count = $this->redis->del($keys);
            }
            return $count;
        }

        if ($this->driver === 'memcached' && $this->memcached) {
            $this->memcached->flush();
            return 1;
        }

        foreach (glob($this->fileDir . '/*.cache') as $file) {
            $raw = @file_get_contents($file);
            $data = $raw ? json_decode($raw, true) : null;
            if ($data && isset($data['key']) && strpos($data['key'], $prefix) === 0) {
                @unlink($file);
                $count++;
            }
        }
        return $count;
    }

    public function flush() {
        if ($this->driver === 'redis' && $this->redis) {
            $this->redis->flushDB();
            return true;
        }

        if ($this->driver === 'memcached' && $this->memcached) {
            return $this->memcached->flush();
        }

        $files = glob($this->fileDir . '/*.cache');
        if (is_array($files)) {
            foreach ($files as $file) {
                @unlink($file);
            }
        }
        return true;
    }

    public function getStats() {
        $stats = array('driver' => $this->driver);

        if ($this->driver === 'redis' && $this->redis) {
            $info = $this->redis->info('stats');
            $stats['hits'] = isset($info['keyspace_hits']) ? $info['keyspace_hits'] : 0;
            $stats['misses'] = isset($info['keyspace_misses']) ? $info['keyspace_misses'] : 0;
            $stats['keys'] = $this->redis->dbSize();
        } elseif ($this->driver === 'memcached' && $this->memcached) {
            $s = $this->memcached->getStats();
            $values = array_values($s);
            $server = isset($values[0]) ? $values[0] : array();
            $stats['hits'] = isset($server['get_hits']) ? $server['get_hits'] : 0;
            $stats['misses'] = isset($server['get_misses']) ? $server['get_misses'] : 0;
        } else {
            $files = glob($this->fileDir . '/*.cache');
            $stats['files'] = is_array($files) ? count($files) : 0;
        }

        return $stats;
    }

    private function sanitizeKey($key) {
        return 'ec_' . $this->ns . '_' . preg_replace('/[^a-zA-Z0-9_:.-]/', '_', (string) $key);
    }

    /** Where the file driver keeps this installation's entries (tests, diagnostics). */
    public function getFileDir() {
        return $this->fileDir;
    }
}

function cache() {
    return AppCache::getInstance();
}

function cacheGet($key) {
    return AppCache::getInstance()->get($key);
}

function cacheSet($key, $value, $ttl = 300) {
    return AppCache::getInstance()->set($key, $value, $ttl);
}

function cacheDelete($key) {
    return AppCache::getInstance()->delete($key);
}

function cacheInvalidate($prefix) {
    return AppCache::getInstance()->invalidatePrefix($prefix);
}
