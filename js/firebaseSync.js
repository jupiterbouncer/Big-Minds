/* Big Minds uses a separate Firebase Auth session for the coordinator dashboard. */
(function (window) {
  'use strict';

  const PARTICIPANTS = 'participantSessions';
  const LEGACY_PARTICIPANTS = 'service_project_plan/participants';
  const safeId = /^[A-Za-z0-9_-]{1,100}$/;
  const planSections = [
    'projectMeta', 'targetClass', 'mentorshipAreas', 'visitSchedule', 'workshops',
    'teamRoles', 'budgetItems', 'assessment', 'handoverChecklist', 'sustainability', 'budgetMeta'
  ];

  function participantRows(source, records) {
    return Object.fromEntries(Object.entries(records || {})
      .filter(([, record]) => record && typeof record === 'object')
      .map(([key, record]) => [
        source + '/' + key,
        { ...record, participantId: record.participantId || key, recordSource: source }
      ]));
  }

  window.FirebaseSync = {
    isInitialized: false,
    isAdmin: false,
    isConnected: false,

    init() {
      if (this.isInitialized) return;
      const sdk = window.firebase;
      if (!sdk?.auth || !sdk?.database || !window.FIREBASE_CONFIG) {
        this.updateStatusUI('local', 'Cloud services unavailable');
        return;
      }

      this.adminPage = Boolean(document.getElementById('admin-auth-form'));
      const name = this.adminPage ? 'bigminds-admin' : '[DEFAULT]';
      try {
        this.app = sdk.apps.find(app => app.name === name) ||
          (this.adminPage ? sdk.initializeApp(window.FIREBASE_CONFIG, name) : sdk.initializeApp(window.FIREBASE_CONFIG));
        this.auth = this.app.auth();
        this.db = this.app.database();
        // Test harnesses on loopback configure emulators before application scripts run.
        const ports = window.BIG_MINDS_EMULATORS;
        if (ports && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
          if (ports.auth) this.auth.useEmulator('http://127.0.0.1:' + ports.auth, { disableWarnings: true });
          if (ports.database) this.db.useEmulator('127.0.0.1', ports.database);
        }

        this.isInitialized = true;
        this.db.ref('.info/connected').on('value', snap => {
          this.isConnected = snap.val() === true;
          if (!this.isConnected) this.updateStatusUI('local', 'Offline');
        });
        if (this.adminPage) {
          this.auth.onIdTokenChanged(user => this.checkAdmin(user));
        } else {
          this.identityReady = new Promise((resolve, reject) => {
            const stop = this.auth.onAuthStateChanged(user => {
              stop();
              resolve(user);
            }, reject);
          });
          window.addEventListener('bigminds:sessionReset', () => this.resetStudentIdentity());
        }
      } catch (error) {
        this.updateStatusUI('error', 'Cloud setup failed');
        console.error('Firebase setup failed', error.code || error.message);
      }
    },

    async checkAdmin(user) {
      let allowed = false;
      try {
        if (user) allowed = (await user.getIdTokenResult()).claims.admin === true;
      } catch {
        this.updateStatusUI('error', 'Could not verify administrator access');
      }
      if (user !== this.auth.currentUser) return;
      this.isAdmin = allowed;
      window.dispatchEvent(new CustomEvent('bigminds:adminChanged', { detail: { isAdmin: allowed, user } }));
    },

    resetStudentIdentity() {
      if (!this.auth || this.adminPage) return;
      const ready = this.studentSignIn || this.identityReady;
      this.studentSignIn = null;
      this.identityReady = Promise.resolve(ready).catch(() => null).then(() => this.auth.signOut());
    },

    async studentUser() {
      this.init();
      if (!this.isInitialized || this.adminPage) throw new Error('Cloud saving is unavailable for this session.');
      await this.identityReady;
      if (!this.auth.currentUser) {
        if (!this.studentSignIn) {
          this.studentSignIn = this.auth.signInAnonymously().finally(() => { this.studentSignIn = null; });
        }
        await this.studentSignIn;
      }
      const user = this.auth.currentUser;
      if (!user?.isAnonymous) throw new Error('Student access requires an anonymous Firebase session.');
      return user;
    },

    async updateParticipant(id, fields) {
      if (!safeId.test(id)) throw new Error('Invalid participant ID');
      const user = await this.studentUser();
      // Include identity in every atomic write: quiz or survey may be the first event.
      await this.db.ref(PARTICIPANTS + '/' + id).update({
        ...fields, authUid: user.uid, participantId: id, updatedAt: new Date().toISOString()
      });
      return fields;
    },

    saveParticipant(data) {
      const fields = {
        displayName: String(data.displayName || data.studentName || 'Explorer').slice(0, 100),
        selectedCurrency: data.selectedCurrency || 'NGN',
        sessionStatus: 'active'
      };
      if (data.createdDate || data.createdAt) fields.createdAt = data.createdDate || data.createdAt;
      return this.updateParticipant(data.participantId, fields);
    },

    saveQuizSubmission(id, quiz) {
      return this.updateParticipant(id, { quiz: {
        answers: quiz.answers || {}, scores: quiz.scores || {},
        preferredAreas: quiz.preferredAreas || [], completedAt: new Date().toISOString(),
        quizVersion: quiz.quizVersion || '2.0'
      } });
    },

    saveSurveySubmission(id, type, survey) {
      if (!['pre', 'post'].includes(type)) return Promise.reject(new Error('Unknown survey type'));
      return this.updateParticipant(id, { [type + 'Survey']: {
        type, answers: survey.answers || {}, score: survey.score, qualitative: survey.qualitative || '',
        completedAt: survey.timestamp || new Date().toISOString(), surveyVersion: survey.surveyVersion || '2.0',
        interests: survey.interests || []
      } });
    },

    savePathwayProgress(id, progress) {
      return this.updateParticipant(id, { pathwayProgress: {
        exploredNodes: progress.exploredNodes || [], completedActivities: progress.completedActivities || [],
        unlockedBadges: progress.unlockedBadges || [], lastActivityAt: new Date().toISOString()
      } });
    },

    saveModuleProgress(id, modules) {
      const fields = {};
      for (const [slug, state] of Object.entries(modules || {})) {
        if (!safeId.test(slug) || !state) continue;
        const prefix = 'moduleProgress/' + slug + '/';
        for (const key of ['completedStages', 'practiceCompleted', 'confidenceRating', 'lastStage']) {
          if (state[key] !== undefined) fields[prefix + key] = state[key];
        }
        for (const key of ['practiceNote', 'reflectionNote']) {
          if (typeof state[key] === 'string') fields[prefix + key] = state[key].slice(0, 2000);
        }
        for (const key of ['quizAnswers', 'resources']) {
          for (const [itemId, value] of Object.entries(state[key] || {})) {
            if (safeId.test(itemId)) fields[prefix + key + '/' + itemId] = value;
          }
        }
        fields[prefix + 'updatedAt'] = new Date().toISOString();
      }
      return Object.keys(fields).length ? this.updateParticipant(id, fields) : Promise.resolve();
    },

    saveCurrencyPreference(id, code) {
      return this.updateParticipant(id, { selectedCurrency: code });
    },

    subscribeToParticipants(callback, onError) {
      if (!this.isAdmin) throw new Error('Administrator access required.');
      const results = {};
      const unsubscribers = [LEGACY_PARTICIPANTS, PARTICIPANTS].map(path => {
        const ref = this.db.ref(path);
        const listener = snap => {
          if (!this.isAdmin) return;
          results[path] = participantRows(path === PARTICIPANTS ? 'current' : 'historical', snap.val());
          if (Object.keys(results).length === 2) callback(Object.assign({}, ...Object.values(results)));
        };
        ref.on('value', listener, onError);
        return () => ref.off('value', listener);
      });
      return () => unsubscribers.forEach(stop => stop());
    },

    async fetchParticipantsOnce() {
      if (!this.isAdmin) throw new Error('Administrator access required.');
      const [historical, current] = await Promise.all(
        [LEGACY_PARTICIPANTS, PARTICIPANTS].map(path => this.db.ref(path).once('value'))
      );
      return Object.assign({}, participantRows('historical', historical.val()), participantRows('current', current.val()));
    },

    syncToRemote(data) {
      if (!this.isAdmin) return;
      clearTimeout(this.pushDebounceTimer);
      const cleanData = Object.fromEntries(planSections.filter(key => data[key] !== undefined).map(key => [key, data[key]]));
      if (cleanData.projectMeta) {
        cleanData.projectMeta = { ...cleanData.projectMeta };
        delete cleanData.projectMeta.adminPasskey;
      }
      this.updateStatusUI('syncing', 'Saving programme plan…');
      this.pushDebounceTimer = setTimeout(async () => {
        if (!this.isAdmin) return;
        try {
          await this.db.ref('service_project_plan').update(cleanData);
          this.updateStatusUI('connected', 'Programme plan saved');
        } catch {
          this.updateStatusUI('error', 'Cloud save failed. Export the plan to keep a copy.');
        }
      }, 300);
    },

    listenForRemotePlannerUpdates() {
      if (!this.isAdmin) return () => {};
      const ref = this.db.ref('service_project_plan');
      const listener = snap => {
        if (!this.isAdmin) return;
        const sections = {};
        for (const key of planSections) {
          if (snap.hasChild(key)) sections[key] = snap.child(key).val();
        }
        if (!Object.keys(sections).length) return;
        const modal = document.getElementById('planner-modal-overlay');
        if (modal && !modal.classList.contains('hidden')) this.pendingRemoteData = sections;
        else window.updatePlanDataFromRemote?.(sections);
      };
      ref.on('value', listener, () => this.updateStatusUI('error', 'Programme plan unavailable'));
      return () => ref.off('value', listener);
    },

    applyPendingUpdate() {
      if (this.isAdmin && this.pendingRemoteData) window.updatePlanDataFromRemote?.(this.pendingRemoteData);
      this.pendingRemoteData = null;
    },

    updateStatusUI(state, text) {
      const badge = document.getElementById('save-indicator');
      if (badge) {
        badge.className = 'save-status-badge sync-' + state;
        badge.textContent = text;
      }
    }
  };

  document.addEventListener('DOMContentLoaded', () => window.FirebaseSync.init());
})(window);
