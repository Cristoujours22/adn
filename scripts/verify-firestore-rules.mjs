const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'demo-adn-rules-test';
const AUTH_PORT = Number(process.env.FIREBASE_AUTH_PORT || 9190);
const FIRESTORE_PORT = Number(process.env.FIREBASE_FIRESTORE_PORT || 8180);
const AUTH_BASE = `http://127.0.0.1:${AUTH_PORT}`;
const FIRESTORE_BASE = `http://127.0.0.1:${FIRESTORE_PORT}`;
const runId = Date.now().toString(36);

const request = async (url, options = {}) => {
  const response = await fetch(url, options);
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: response.status, body, text };
};

const assertStatus = (result, expected, label) => {
  if (result.status !== expected) {
    throw new Error(`${label}: expected HTTP ${expected}, got ${result.status}: ${result.text}`);
  }
};

const assertEqual = (actual, expected, label) => {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
};

const assert = (condition, label) => {
  if (!condition) throw new Error(label);
};

const authUrl = `${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`;
const firestoreDocumentUrl = (segments) => (
  `${FIRESTORE_BASE}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${segments.map(encodeURIComponent).join('/')}`
);

const firestoreHeaders = (token) => ({
  'Content-Type': 'application/json',
  ...(token ? { Authorization: `Bearer ${token}` } : {})
});

const toFirestoreValue = (value) => {
  if (value === null) return { nullValue: null };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toFirestoreValue) } };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === 'object') {
    return {
      mapValue: {
        fields: Object.fromEntries(
          Object.entries(value).map(([key, entry]) => [key, toFirestoreValue(entry)])
        )
      }
    };
  }
  return { stringValue: String(value) };
};

const fromFirestoreValue = (value) => {
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('stringValue' in value) return value.stringValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(fromFirestoreValue);
  if ('mapValue' in value) {
    return Object.fromEntries(
      Object.entries(value.mapValue.fields || {}).map(([key, entry]) => [key, fromFirestoreValue(entry)])
    );
  }
  throw new Error(`Unsupported Firestore REST value: ${JSON.stringify(value)}`);
};

const toDocument = (data) => ({
  fields: Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, toFirestoreValue(value)])
  )
});

const fromDocument = (body) => Object.fromEntries(
  Object.entries(body.fields || {}).map(([key, value]) => [key, fromFirestoreValue(value)])
);

const firestoreGet = (token, ...path) => request(
  firestoreDocumentUrl(path),
  { headers: firestoreHeaders(token) }
);

const firestorePatch = (token, path, data) => request(
  firestoreDocumentUrl(path),
  {
    method: 'PATCH',
    headers: firestoreHeaders(token),
    body: JSON.stringify(toDocument(data))
  }
);

const firestoreDelete = (token, ...path) => request(
  firestoreDocumentUrl(path),
  { method: 'DELETE', headers: firestoreHeaders(token) }
);

const createUser = async (email) => {
  const result = await request(authUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password: 'rules-test-password',
      returnSecureToken: true
    })
  });
  assertStatus(result, 200, `create auth user ${email}`);
  assert(result.body?.localId && result.body?.idToken, `Auth Emulator did not return credentials for ${email}.`);
  return { uid: result.body.localId, token: result.body.idToken };
};

const resetEmulators = async () => {
  const authReset = await request(`${AUTH_BASE}/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: 'DELETE' });
  assert([200, 204].includes(authReset.status), `Auth Emulator reset failed: ${authReset.text}`);
  const firestoreReset = await request(
    `${FIRESTORE_BASE}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' }
  );
  assert([200, 204].includes(firestoreReset.status), `Firestore Emulator reset failed: ${firestoreReset.text}`);
};

const template = (uid, id, templateVersion = 1, overrides = {}) => ({
  id,
  schemaVersion: 1,
  templateVersion,
  name: 'Circle template',
  kind: 'service-geometry',
  payload: {
    primitive: 'circle',
    parameters: { radiusMm: 25 }
  },
  ownerId: uid,
  ...overrides
});

const templatePath = (uid, id) => ['userGeometryTemplates', uid, 'templates', id];

const scenarios = [];
const runScenario = async (name, callback) => {
  try {
    await callback();
    scenarios.push({ name, passed: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    scenarios.push({ name, passed: false, error });
    console.error(`FAIL ${name}: ${error.message}`);
  }
};

try {
  await resetEmulators();
  const owner = await createUser(`rules-owner-${runId}@example.test`);
  const other = await createUser(`rules-other-${runId}@example.test`);

  await runScenario('unauthenticated denial', async () => {
    const legacyPath = ['legacyCollection', `unauth-${runId}`];
    const seeded = await firestorePatch(owner.token, legacyPath, { value: 'private' });
    assertStatus(seeded, 200, 'seed legacy document');

    const unauthenticatedRead = await firestoreGet(null, ...legacyPath);
    assertStatus(unauthenticatedRead, 403, 'unauthenticated legacy read');
    const unauthenticatedCreate = await firestorePatch(
      null,
      templatePath(owner.uid, `unauth-${runId}`),
      template(owner.uid, `unauth-${runId}`)
    );
    assertStatus(unauthenticatedCreate, 403, 'unauthenticated template create');
  });

  await runScenario('owner create/read/update/delete', async () => {
    const id = `crud-${runId}`;
    const path = templatePath(owner.uid, id);
    const created = await firestorePatch(owner.token, path, template(owner.uid, id));
    assertStatus(created, 200, 'owner create');

    const read = await firestoreGet(owner.token, ...path);
    assertStatus(read, 200, 'owner read');
    assertEqual(fromDocument(read.body).ownerId, owner.uid, 'stored owner id');
    assertEqual(fromDocument(read.body).templateVersion, 1, 'stored initial version');

    const updated = await firestorePatch(
      owner.token,
      path,
      template(owner.uid, id, 2, { name: 'Updated circle template' })
    );
    assertStatus(updated, 200, 'owner update');

    const updatedRead = await firestoreGet(owner.token, ...path);
    assertStatus(updatedRead, 200, 'owner read after update');
    assertEqual(fromDocument(updatedRead.body).templateVersion, 2, 'stored updated version');
    assertEqual(fromDocument(updatedRead.body).name, 'Updated circle template', 'stored updated name');

    const deleted = await firestoreDelete(owner.token, ...path);
    assertStatus(deleted, 200, 'owner delete');
    const afterDelete = await firestoreGet(owner.token, ...path);
    assertStatus(afterDelete, 404, 'owner read after delete');
  });

  await runScenario('cross-user read/write denial', async () => {
    const id = `cross-user-${runId}`;
    const path = templatePath(owner.uid, id);
    const created = await firestorePatch(owner.token, path, template(owner.uid, id));
    assertStatus(created, 200, 'seed cross-user template');

    const crossUserRead = await firestoreGet(other.token, ...path);
    assertStatus(crossUserRead, 403, 'cross-user read');
    const crossUserWrite = await firestorePatch(
      other.token,
      path,
      template(owner.uid, id, 2, { name: 'Cross-user mutation' })
    );
    assertStatus(crossUserWrite, 403, 'cross-user write');
    const crossUserDelete = await firestoreDelete(other.token, ...path);
    assertStatus(crossUserDelete, 403, 'cross-user delete');

    const ownerRead = await firestoreGet(owner.token, ...path);
    assertStatus(ownerRead, 200, 'owner read after cross-user attempts');
    assertEqual(fromDocument(ownerRead.body).name, 'Circle template', 'cross-user mutation was not stored');
    await firestoreDelete(owner.token, ...path);
  });

  await runScenario('wrong owner/id/version denial without mutation', async () => {
    const cases = [
      ['wrong-owner', template(owner.uid, `wrong-owner-${runId}`, 1, { ownerId: other.uid })],
      ['wrong-id', template(owner.uid, `wrong-id-value-${runId}`, 1)],
      ['wrong-version', template(owner.uid, `wrong-version-${runId}`, 2)]
    ];

    for (const [label, data] of cases) {
      const id = `${label}-${runId}`;
      const result = await firestorePatch(owner.token, templatePath(owner.uid, id), data);
      assertStatus(result, 403, `${label} create`);
      const stored = await firestoreGet(owner.token, ...templatePath(owner.uid, id));
      assertStatus(stored, 404, `${label} mutation check`);
    }
  });

  await runScenario('stale update denial', async () => {
    const id = `stale-${runId}`;
    const path = templatePath(owner.uid, id);
    const created = await firestorePatch(owner.token, path, template(owner.uid, id));
    assertStatus(created, 200, 'seed stale-update template');

    const stale = await firestorePatch(
      owner.token,
      path,
      template(owner.uid, id, 1, { name: 'Stale mutation' })
    );
    assertStatus(stale, 403, 'stale update');
    const stored = await firestoreGet(owner.token, ...path);
    assertStatus(stored, 200, 'stale update mutation check');
    assertEqual(fromDocument(stored.body).templateVersion, 1, 'stale update version unchanged');
    assertEqual(fromDocument(stored.body).name, 'Circle template', 'stale update data unchanged');
    await firestoreDelete(owner.token, ...path);
  });

  await runScenario('authenticated legacy collection access remains allowed', async () => {
    const path = ['legacyCollection', `authenticated-${runId}`];
    const created = await firestorePatch(owner.token, path, { value: 'legacy-v1' });
    assertStatus(created, 200, 'authenticated legacy create');
    const read = await firestoreGet(owner.token, ...path);
    assertStatus(read, 200, 'authenticated legacy read');
    assertEqual(fromDocument(read.body).value, 'legacy-v1', 'legacy value after create');
    const updated = await firestorePatch(owner.token, path, { value: 'legacy-v2' });
    assertStatus(updated, 200, 'authenticated legacy update');
    const updatedRead = await firestoreGet(owner.token, ...path);
    assertStatus(updatedRead, 200, 'authenticated legacy read after update');
    assertEqual(fromDocument(updatedRead.body).value, 'legacy-v2', 'legacy value after update');
    const deleted = await firestoreDelete(owner.token, ...path);
    assertStatus(deleted, 200, 'authenticated legacy delete');
  });

  const passed = scenarios.filter(({ passed: scenarioPassed }) => scenarioPassed).length;
  console.log(`SCENARIOS: ${passed}/${scenarios.length} passed`);
  if (passed !== scenarios.length) {
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`SETUP ERROR: ${error.message}`);
  process.exitCode = 1;
}
