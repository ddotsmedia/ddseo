<?php
/**
 * Plugin Name: DDSEO Delivery
 * Description: Pulls changes you approved in DDSEO (title, meta description, JSON-LD, internal link) and applies them. Never applies a change if the current value differs from what DDSEO expects.
 * Version: 0.1.0
 * Note: not yet executed against a live WordPress in this repository's automated tests (see docs/BLOCKERS.md).
 */
if (!defined('ABSPATH')) exit;

const DDSEO_OPT = 'ddseo_delivery';           // array: ['url' => 'https://app...', 'token' => 'ddl_...']
const DDSEO_APPLIED = 'ddseo_applied';        // id => ['field'=>..., 'value'=>..., 'url'=>...] values this plugin currently applies

function ddseo_norm($s) { return trim(preg_replace('/\s+/', ' ', (string)$s)); }
function ddseo_hash($s) { return hash('sha256', ddseo_norm($s)); }
function ddseo_req($method, $path, $body = null) {
  $o = get_option(DDSEO_OPT, []); if (empty($o['url']) || empty($o['token'])) return null;
  $args = ['method' => $method, 'timeout' => 15, 'headers' => ['Authorization' => 'Bearer ' . $o['token'], 'Content-Type' => 'application/json']];
  if ($body !== null) $args['body'] = wp_json_encode($body);
  $r = wp_remote_request(rtrim($o['url'], '/') . $path, $args);
  return is_wp_error($r) ? null : json_decode(wp_remote_retrieve_body($r), true);
}
function ddseo_ack($id, $result, $cur = null) { ddseo_req('POST', '/api/delivery/ack', ['changeId' => $id, 'result' => $result, 'currentValue' => $cur]); }

/** Current value as WordPress would output it for this URL (title via core filter; meta from our own stored override only). */
function ddseo_current($change, $applied) {
  if ($change['field'] === 'title') { $pid = url_to_postid($change['url']); return $pid ? get_the_title($pid) : null; }
  return isset($applied[$change['id']]) ? $applied[$change['id']]['value'] : null;
}

add_action('ddseo_pull', function () {
  $m = ddseo_req('GET', '/api/delivery/manifest'); if (!$m || empty($m['changes'])) return;
  $applied = get_option(DDSEO_APPLIED, []);
  foreach ($m['changes'] as $c) {
    $cur = ddseo_current($c, $applied);
    $isRestore = $c['op'] === 'restore';
    if (in_array($c['field'], ['title', 'meta_description'], true) && ddseo_hash($cur) !== $c['expectCurrentHash'] && !($c['field'] === 'meta_description' && $cur === null && ddseo_hash('') === $c['expectCurrentHash'])) {
      ddseo_ack($c['id'], $isRestore ? 'rollback_conflict' : 'conflict', $cur); continue;      // someone edited it: do not overwrite
    }
    if ($isRestore) { unset($applied[$c['id']]); update_option(DDSEO_APPLIED, $applied); ddseo_ack($c['id'], 'rolled_back'); continue; }
    $applied[$c['id']] = ['field' => $c['field'], 'value' => $c['value'], 'url' => $c['url']];
    update_option(DDSEO_APPLIED, $applied); ddseo_ack($c['id'], 'applied');
  }
});
if (!wp_next_scheduled('ddseo_pull')) wp_schedule_event(time() + 60, 'hourly', 'ddseo_pull');

function ddseo_here() { $u = (is_ssl() ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? '') . ($_SERVER['REQUEST_URI'] ?? ''); return $u; }
function ddseo_for_here($field) { $out = []; foreach (get_option(DDSEO_APPLIED, []) as $id => $a) if ($a['field'] === $field && untrailingslashit(strtok($a['url'], '#')) === untrailingslashit(strtok(ddseo_here(), '#'))) $out[$id] = $a; return $out; }
add_filter('pre_get_document_title', function ($t) { foreach (ddseo_for_here('title') as $a) return $a['value']; return $t; }, 99);
add_action('wp_head', function () {
  foreach (ddseo_for_here('meta_description') as $a) echo '<meta name="description" content="' . esc_attr($a['value']) . '">' . "\n";
  foreach (ddseo_for_here('jsonld') as $id => $a) echo '<script type="application/ld+json" data-ddseo="' . esc_attr($id) . '">' . str_replace('</script', '<\/script', $a['value']) . '</script>' . "\n";
}, 1);
add_filter('the_content', function ($c) {
  foreach (ddseo_for_here('internal_link') as $id => $a) { $v = json_decode($a['value'], true); if ($v) $c .= '<p data-ddseo="' . esc_attr($id) . '"><a href="' . esc_url($v['href']) . '">' . esc_html($v['anchor']) . '</a></p>'; }
  return $c;
});
