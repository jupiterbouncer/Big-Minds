'use strict';

const assert = require('node:assert/strict');
const { account, host, project } = require('./local-fixture.cjs');

async function run() {
  const [student, peer, admin] = await Promise.all([account(), account(), account(true)]);
  const id = 'qa-' + crypto.randomUUID();
  const record = { participantId: id, authUid: student.uid, updatedAt: new Date().toISOString(), displayName: 'Fixture' };
  const db = 'http://' + host + ':9000/';
  async function rtdb(path, identity, method = 'GET', data) {
    const query = new URLSearchParams({ ns: project + '-default-rtdb' });
    if (identity) query.set('auth', identity.token);
    return fetch(db + path + '.json?' + query, {
      method, headers: { 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined
    });
  }
  async function expectStatus(request, statuses, description) {
    const response = await request;
    assert.ok(statuses.includes(response.status), description + ': ' + response.status + ' ' + (await response.text()).slice(0, 500));
    console.log('PASS ' + description);
  }
  const studentPath = 'participantSessions/' + id;
  await expectStatus(rtdb(studentPath, student, 'PUT', record), [200], 'participant creates owned record');
  await expectStatus(rtdb(studentPath, student), [200], 'participant reads own record');
  await expectStatus(rtdb(studentPath, peer), [401, 403], 'different participant cannot read record');
  await expectStatus(rtdb(studentPath, peer, 'PATCH', {displayName: 'Peer'}), [401, 403], 'different participant cannot change record');
  await expectStatus(rtdb('participantSessions', student), [401, 403], 'participant cannot list students');
  await expectStatus(rtdb('participantSessions', admin), [200], 'coordinator can list students');
  await expectStatus(rtdb('service_project_plan', student), [401, 403], 'participant cannot read legacy planner');
  await expectStatus(rtdb('service_project_plan', admin), [200], 'coordinator can read legacy planner');

}

run().catch(error => { console.error(error); process.exitCode = 1; });
