import assert from "node:assert/strict";
import test from "node:test";
import { encryptPqcSeed, withDecryptedPqcSeed } from "../src/session/pqcKeyBackup.ts";

test("PQC backup round-trips and clears the restored seed after use", async () => {
  const seed = new Uint8Array(32).fill(0xa5);
  const password = "correct horse battery staple";
  const backup = await encryptPqcSeed(seed, password);
  assert.notDeepEqual(await encryptPqcSeed(seed, password), backup);
  let restored;
  await withDecryptedPqcSeed(backup, password, (value) => {
    restored = value;
    assert.deepEqual(value, seed);
  });
  assert.deepEqual(restored, new Uint8Array(32));
  assert.deepEqual(seed, new Uint8Array(32).fill(0xa5));

  await assert.rejects(withDecryptedPqcSeed(backup, "wrong", assert.fail), /backup or password/);
  const modified = backup.slice();
  modified[modified.length - 1] ^= 1;
  await assert.rejects(withDecryptedPqcSeed(modified, password, assert.fail), /backup or password/);
  await assert.rejects(withDecryptedPqcSeed(backup.slice(1), password, assert.fail), /Unsupported/);
  await assert.rejects(encryptPqcSeed(new Uint8Array(31), password), /seed length/);
});

for (const kind of ["ml-dsa-65","ed25519"]) {
  test("JAM " + kind + " backup is isolated from other wallet formats", async () => {
    const seed = crypto.getRandomValues(new Uint8Array(32));
    const password = "local dev fixture";
    const backup = await encryptPqcSeed(seed,password,kind);
    await withDecryptedPqcSeed(backup,password,bytes=>assert.deepEqual(bytes,seed),kind);
    await assert.rejects(withDecryptedPqcSeed(backup,password,assert.fail));
    await assert.rejects(withDecryptedPqcSeed(backup,password,assert.fail,kind==="ed25519"?"ml-dsa-65":"ed25519"));
    await assert.rejects(withDecryptedPqcSeed(backup,"wrong",assert.fail,kind));
    backup[backup.length-1]^=1;
    await assert.rejects(withDecryptedPqcSeed(backup,password,assert.fail,kind));
  });
}
