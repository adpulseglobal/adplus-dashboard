const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const filename = join(__dirname, "../src/admin/admin.service.ts");
const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
}).outputText;
const admin = { exports: {} };
new Function("require", "exports", compiled)((name) => name === "../auth/auth.service"
  ? { hashPassword: async () => "fixture-hash" }
  : require(name), admin.exports);
const { AdminService } = admin.exports;
const actor = { id: "actor", isSuperAdmin: false, permissions: ["users.create", "users.assign_role", "roles.view"] };
const roleId = "11111111-1111-4111-8111-111111111111";

test("user creation waits for role authorization before writing", async () => {
  const authorization = Promise.withResolvers();
  let writes = 0;
  const database = {
    query: () => authorization.promise,
    transaction: async (write) => {
      writes += 1;
      return write({ query: async () => ({ rows: [{ id: "new-user", email: "new@example.test" }] }) });
    },
  };
  const creation = new AdminService(database, {}).createUser(actor, "new@example.test", roleId);
  try {
    await new Promise(setImmediate);
    assert.equal(writes, 0);
  } finally {
    authorization.resolve({ rows: [{ code: "roles.view" }], rowCount: 1 });
    await creation;
  }
  assert.equal(writes, 1);
});

test("user creation rejects a role the actor cannot assign without writing", async () => {
  const database = {
    query: async () => ({ rows: [{ code: "meta_ads.view" }], rowCount: 1 }),
    transaction: async () => assert.fail("User creation must not write for an unauthorized role."),
  };
  await assert.rejects(
    new AdminService(database, {}).createUser(actor, "new@example.test", roleId),
    { name: "ForbiddenException" },
  );
});
