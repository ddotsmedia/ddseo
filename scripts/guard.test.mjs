import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { check } from "./guard.mjs";

const blocked = ["rm -rf x", "rm -fr x", "rm -r x", "rm -f -r x", "rm --recursive x", "ls && rm -rf b", 'bash -c "rm -rf /tmp/x"', "sudo rm -Rf a", "git reset --hard HEAD~1", "git push -f", "git push --force origin main", "git push --force-with-lease", "git push origin +main", "git push origin main -f", "git -c a=b push --force", "git clean -fd", "docker system prune", "docker image prune -a", "docker volume prune", "docker system df", "pm2 restart x", "ssh h 'pm2 list'", "systemctl restart all", "docker compose down", "docker compose -p other down", "docker compose -p ddseo down -v", "docker-compose down --volumes", "certbot --nginx -d a.com", "sudo systemctl restart nginx", "service nginx restart", "while true; do gh run view 1; sleep 5; done", "for i in 1 2; do gh run list; done", "until gh run view 1; do sleep 9; done", "watch gh run list", "gh run list; sleep 60"];
const allowed = ["gh run watch 123 --exit-status", "gh run list --limit 3", "gh run view 123 --log-failed | tail -40", "docker compose -p ddseo down", "docker compose -p ddseo up -d", "docker compose -f x.yml up -d", "git mv a b", "git push origin main", "git -c credential.helper= push", "git reset --soft HEAD~1", "git status", "rm file.txt", "rm -f file.txt", "ls -la", "pnpm test", "git push origin feature/x-force", "echo remove", "nginx -t", "sudo systemctl reload nginx", "docker ps -a", "node scripts/guard.mjs", "git commit -m 'fix prune of items'"];
test("blocked commands", () => { for (const c of blocked) assert.ok(check(c), c); });
test("allowed commands", () => { for (const c of allowed) assert.equal(check(c), null, c); });
test("hook protocol: stdin JSON, exit 2 + reason to block, exit 0 otherwise", () => {
  const run = (command) => spawnSync("node", ["scripts/guard.mjs"], { input: JSON.stringify({ tool_input: { command } }), encoding: "utf8" });
  const b = run("rm -rf x"); assert.equal(b.status, 2); assert.match(b.stderr, /^guard: /);
  assert.equal(run("ls").status, 0);
  assert.equal(spawnSync("node", ["scripts/guard.mjs"], { input: "not json", encoding: "utf8" }).status, 0);
});
