/// <reference types="mocha" />
import { app, request, assert } from './common.ts';
import { config, validateConfig } from '../../src/config/index.js';
import { UserModel } from '../../src/db/models/user.model.js';
import { appInfo } from '../../src/lib/app-info.js';

// config is read at start-up in production; here the flag is flipped per test and always put back.
describe('test mode', () => {
  const originalEnv = config.nodeEnv;
  afterEach(() => {
    config.testMode = false;
    config.nodeEnv = originalEnv;
  });
  // The shared database must end up without the account these tests make, so later suites see what they expect.
  after(async () => {
    await UserModel.deleteMany({ providerId: 'test-mode-user' });
  });

  it('every request is the one test user, with no cookie and no token', async () => {
    config.testMode = true;
    const res = await request(app).get('/auth/me');
    assert.equal(res.status, 200);
    assert.match(res.body.email, /@test-mode\.invalid$/);
    assert.equal(res.body.role, 'admin');
    const again = await request(app).get('/auth/me').set('Authorization', 'Bearer garbage');
    assert.equal(again.body.id, res.body.id, 'the same account every time');
  });

  it('switches the sign-in routes off', async () => {
    config.testMode = true;
    assert.equal(
      (await request(app).post('/auth/dev-login').send({ email: 'x@example.com' })).status,
      403,
    );
    assert.equal((await request(app).get('/auth/google')).status, 403);
    assert.equal((await request(app).get('/auth/microsoft')).status, 403);
  });

  it('says so on /api/info, and only then', () => {
    assert.equal(appInfo({}).testMode, undefined);
    assert.equal(appInfo({ TEST_MODE: 'true' }).testMode, true);
  });

  it('is refused at start-up in production, so it can never open a real deployment', () => {
    config.testMode = true;
    config.nodeEnv = 'production';
    assert.throws(() => validateConfig(), /TEST_MODE=true is not allowed in production/);
  });

  it('does nothing while it is off: no session is still a 401', async () => {
    assert.equal((await request(app).get('/auth/me')).status, 401);
  });
});
