import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import moment from 'moment';

/**
 * Tests the app side of automatic check-in (src/utils/autoCheckIn.ts): importing the native
 * check-ins into the app's database, and handing the sites to the native code. The native module,
 * the app database, Supabase and the permission APIs are replaced by small in-memory fakes.
 */

// ---- Fakes ----------------------------------------------------------------------------------------

type Row = Record<string, any>;

const mockDb = {
  sessions: new Map<string, Row>(),
  mirror: new Map<string, number>(),
  checkOutMirror: new Map<string, number>(),
  calls: [] as string[],
  failIds: new Set<string>(), // reading these sessions throws
};

const mockNative = {
  records: [] as Row[],
  acks: [] as { id: string; status: number }[][],
  cancelResult: true,
  disabledReason: null as string | null,
  started: [] as Row[],
  stopCount: 0,
  checkOutConfigs: [] as Row[],
  checkOuts: [] as Row[],
  checkOutAcks: [] as { sessionId: string; status: number }[][],
  getAutoCheckIns: async (): Promise<Row[]> => mockNative.records.map(r => ({ ...r })),
};

const mockServer = {
  offline: false,
  autoEnabled: true,
  autoCheckOutEnabled: false,
  employeeUpdates: [] as Row[],
  assignments: [] as Row[],
  projects: [] as Row[],
  commonLocations: [] as Row[],
  sessionsToday: [] as Row[],
  signedInUserId: 'worker-1' as string | null,
  onGetSession: null as null | (() => void),
};

const mockStorage = new Map<string, string>();

const mockPermissions = {
  foreground: true,
  background: true,
  notifications: true,
  iosStatus: undefined as number | undefined,
  onBackgroundCheck: null as null | (() => void),
};

const mockToast = { show: jest.fn() };

jest.mock('background-location', () => ({
  AutoCheckInStatus: jest.requireActual<any>('../../../modules/background-location/src/AutoCheckInStatus').AutoCheckInStatus,
  AutoCheckOutStatus: jest.requireActual<any>('../../../modules/background-location/src/AutoCheckInStatus').AutoCheckOutStatus,
  getAutoCheckIns: () => mockNative.getAutoCheckIns(),
  ackAutoCheckIns: async (items: { id: string; status: number }[]) => {
    mockNative.acks.push(items);
  },
  cancelAutoCheckIn: async (id: string) => {
    if (!mockNative.cancelResult) return false;
    const r = mockNative.records.find(x => x.id === id);
    if (r) r.status = 5;
    return true;
  },
  startGeofenceMonitoring: async (config: Row) => {
    mockNative.started.push(config);
  },
  stopGeofenceMonitoring: async () => {
    mockNative.stopCount++;
  },
  getAutoCheckInDisabledReason: async () => mockNative.disabledReason,
  clearAutoCheckInDisabledReason: async () => {
    mockNative.disabledReason = null;
  },
  setLocalizedStrings: async () => {},
  setAutoCheckOutConfig: async (config: Row) => {
    mockNative.checkOutConfigs.push(config);
  },
  getAutoCheckOuts: async () => mockNative.checkOuts.map(r => ({ ...r })),
  ackAutoCheckOuts: async (items: { sessionId: string; status: number }[]) => {
    mockNative.checkOutAcks.push(items);
  },
}));

jest.mock('../../db/database', () => ({
  getLocalWorkSessionById: async (id: string) => {
    if (mockDb.failIds.has(id)) throw new Error('database error');
    const s = mockDb.sessions.get(id);
    return s ? { ...s } : null;
  },
  getLocalWorkSessions: async (workerId: string, date: string) =>
    [...mockDb.sessions.values()].filter(
      s => s.worker_id === workerId && (s.start_time.slice(0, 10) === date || s.assigned_date === date)
    ),
  getOtherOpenLocalSession: async (workerId: string, exceptId: string) =>
    [...mockDb.sessions.values()]
      .filter(s => s.worker_id === workerId && s.id !== exceptId && !s.end_time && !s.synced && !mockDb.mirror.has(s.id))
      .sort((a, b) => a.start_time.localeCompare(b.start_time))[0] ?? null,
  insertLocalWorkSession: async (session: Row) => {
    mockDb.calls.push(`insert:${session.id}`);
    mockDb.sessions.set(session.id, { ...session });
  },
  deleteLocalWorkSession: async (id: string) => {
    mockDb.calls.push(`delete:${id}`);
    mockDb.sessions.delete(id);
  },
  markWorkSessionsAsSynced: async (ids: string[]) => {
    for (const id of ids) {
      const s = mockDb.sessions.get(id);
      if (s) s.synced = true;
    }
  },
  setAutoCheckInMirror: async (id: string, _assignmentId: string, _localDate: string, status: number) => {
    mockDb.mirror.set(id, status);
  },
  getAutoCheckInMirrorStatus: async (id: string) => mockDb.mirror.get(id) ?? null,
  updateLocalWorkSession: async (session: Row) => {
    mockDb.calls.push(`update:${session.id}`);
    if (mockDb.sessions.has(session.id)) mockDb.sessions.set(session.id, { ...session });
  },
  setAutoCheckOutMirror: async (id: string, _endTime: string, status: number) => {
    mockDb.checkOutMirror.set(id, status);
  },
  getAutoCheckOutMirrorStatus: async (id: string) => mockDb.checkOutMirror.get(id) ?? null,
}));

/** Chainable stand-in for supabase.from(...): answers from mockServer when awaited. */
function mockQuery(table: string) {
  const q: Row = { table, op: 'select', payload: null };
  const answer = () => {
    if (mockServer.offline) return { data: null, error: { message: 'Network request failed' } };
    if (q.op === 'update') {
      if (table === 'employees') {
        mockServer.employeeUpdates.push(q.payload);
        if ('auto_checkin_enabled' in q.payload) mockServer.autoEnabled = q.payload.auto_checkin_enabled;
        if ('auto_checkout_enabled' in q.payload) mockServer.autoCheckOutEnabled = q.payload.auto_checkout_enabled;
      }
      return { data: null, error: null };
    }
    switch (table) {
      case 'employees': return {
        data: { auto_checkin_enabled: mockServer.autoEnabled, auto_checkout_enabled: mockServer.autoCheckOutEnabled },
        error: null,
      };
      case 'worker_assignments': return { data: mockServer.assignments, error: null };
      case 'projects': return { data: mockServer.projects, error: null };
      case 'common_locations': return { data: mockServer.commonLocations, error: null };
      case 'work_sessions': return { data: mockServer.sessionsToday, error: null };
      default: return { data: [], error: null };
    }
  };
  const api: any = {
    select: () => api,
    update: (payload: Row) => { q.op = 'update'; q.payload = payload; return api; },
    eq: () => api,
    gte: () => api,
    lte: () => api,
    in: () => api,
    order: () => api,
    maybeSingle: () => api,
    then: (resolve: any, reject: any) => Promise.resolve().then(answer).then(resolve, reject),
  };
  return api;
}

jest.mock('../supabase', () => ({
  supabase: {
    from: (table: string) => mockQuery(table),
    auth: {
      getSession: async () => {
        mockServer.onGetSession?.();
        const id = mockServer.signedInUserId;
        return { data: { session: id ? { user: { id } } : null } };
      },
    },
  },
}));

jest.mock('../../i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => mockStorage.get(k) ?? null,
    setItem: async (k: string, v: string) => { mockStorage.set(k, v); },
    removeItem: async (k: string) => { mockStorage.delete(k); },
  },
}));

jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: async () => ({ granted: mockPermissions.foreground }),
  requestForegroundPermissionsAsync: async () => ({ granted: mockPermissions.foreground }),
  getBackgroundPermissionsAsync: async () => {
    mockPermissions.onBackgroundCheck?.();
    return { granted: mockPermissions.background };
  },
  requestBackgroundPermissionsAsync: async () => ({ granted: mockPermissions.background }),
}));

jest.mock('expo-notifications', () => ({
  IosAuthorizationStatus: { NOT_DETERMINED: 0, DENIED: 1, AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 },
  getPermissionsAsync: async () => ({
    granted: mockPermissions.notifications,
    canAskAgain: true,
    ios: mockPermissions.iosStatus === undefined ? undefined : { status: mockPermissions.iosStatus },
  }),
  requestPermissionsAsync: async () => ({ granted: mockPermissions.notifications, canAskAgain: true }),
}));

jest.mock('react-native-toast-message', () => ({ __esModule: true, default: mockToast }));

// ---- Helpers --------------------------------------------------------------------------------------

type AutoCheckInModule = typeof import('../autoCheckIn');
let auto: AutoCheckInModule;

const WORKER = 'worker-1';
const COMPANY = 'company-1';
const TODAY = moment().format('YYYY-MM-DD');
const IDENTITY = { workerId: WORKER, companyId: COMPANY, deviceToken: 'token', deviceSecret: 'secret' };

const STATUS = { QUEUED: 0, ON_SERVER: 1, REFUSED: 2, ALREADY_CHECKED_IN: 3, OPEN_SESSION_EARLIER: 4, CANCELLED: 5 };

function nativeRecord(overrides: Row = {}): Row {
  return {
    id: 'auto-1',
    status: STATUS.QUEUED,
    workerId: WORKER,
    companyId: COMPANY,
    assignmentId: 'assignment-1',
    siteKey: 'project:project-1',
    localDate: TODAY,
    startTime: `${TODAY}T08:00:00.000Z`,
    assignedDate: TODAY,
    sortKey: 'a',
    refId: 'project-1',
    refType: 'project',
    ended: 0,
    ...overrides,
  };
}

function localSession(overrides: Row = {}): Row {
  return {
    id: 'auto-1',
    worker_id: WORKER,
    company_id: COMPANY,
    assignment_id: 'assignment-1',
    start_time: `${TODAY}T08:00:00.000Z`,
    end_time: null,
    assigned_date: TODAY,
    synced: false,
    ...overrides,
  };
}

const lastAcks = () => mockNative.acks[mockNative.acks.length - 1];

beforeEach(() => {
  mockDb.sessions.clear();
  mockDb.mirror.clear();
  mockDb.checkOutMirror.clear();
  mockDb.calls = [];
  mockDb.failIds.clear();
  mockNative.records = [];
  mockNative.acks = [];
  mockNative.cancelResult = true;
  mockNative.disabledReason = null;
  mockNative.started = [];
  mockNative.stopCount = 0;
  mockNative.checkOutConfigs = [];
  mockNative.checkOuts = [];
  mockNative.checkOutAcks = [];
  mockNative.getAutoCheckIns = async () => mockNative.records.map(r => ({ ...r }));
  mockServer.offline = false;
  mockServer.autoEnabled = true;
  mockServer.autoCheckOutEnabled = false;
  mockServer.employeeUpdates = [];
  mockServer.assignments = [
    { id: 'assignment-1', assigned_date: TODAY, sort_key: 'a', ref_id: 'project-1', ref_type: 'project' },
    { id: 'assignment-2', assigned_date: TODAY, sort_key: 'b', ref_id: 'yard-1', ref_type: 'common_location' },
    { id: 'assignment-3', assigned_date: TODAY, sort_key: 'c', ref_id: 'project-no-location', ref_type: 'project' },
  ];
  mockServer.projects = [
    { id: 'project-1', name: 'Site 1', latitude: 48.2, longitude: 16.3, check_in_radius: 80 },
    { id: 'project-no-location', name: 'Site without location', latitude: null, longitude: null, check_in_radius: 100 },
  ];
  mockServer.commonLocations = [{ id: 'yard-1', name: 'Yard', latitude: '47.1', longitude: '15.2' }];
  mockServer.sessionsToday = [];
  mockServer.signedInUserId = WORKER;
  mockServer.onGetSession = null;
  mockStorage.clear();
  mockPermissions.foreground = true;
  mockPermissions.background = true;
  mockPermissions.notifications = true;
  mockPermissions.iosStatus = undefined;
  mockPermissions.onBackgroundCheck = null;
  mockToast.show.mockClear();
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-key';

  // Fresh module state (generation counter, refresh throttle, import queue) for every test.
  jest.resetModules();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  auto = require('../autoCheckIn');
});

// ---- importAutoCheckIns ---------------------------------------------------------------------------

describe('importAutoCheckIns', () => {
  it('does nothing when native code has no check-ins', async () => {
    await expect(auto.importAutoCheckIns(WORKER)).resolves.toBe(false);
    expect(mockNative.acks).toHaveLength(0);
  });

  it('returns false when the native check-ins cannot be read', async () => {
    mockNative.getAutoCheckIns = async () => { throw new Error('native failure'); };
    await expect(auto.importAutoCheckIns(WORKER)).resolves.toBe(false);
  });

  describe('queued (0)', () => {
    it('adds an open, unsynced session and acknowledges it', async () => {
      mockNative.records = [nativeRecord()];
      await expect(auto.importAutoCheckIns(WORKER)).resolves.toBe(true);

      expect(mockDb.sessions.get('auto-1')).toMatchObject({
        id: 'auto-1',
        worker_id: WORKER,
        company_id: COMPANY,
        assignment_id: 'assignment-1',
        start_time: `${TODAY}T08:00:00.000Z`,
        end_time: null,
        assigned_date: TODAY,
        sort_key: 'a',
        ref_id: 'project-1',
        ref_type: 'project',
        synced: false,
      });
      expect(mockDb.mirror.get('auto-1')).toBe(STATUS.QUEUED);
      expect(lastAcks()).toEqual([{ id: 'auto-1', status: STATUS.QUEUED }]);
    });

    it('does not insert it again when the app already has it', async () => {
      mockDb.sessions.set('auto-1', localSession());
      mockNative.records = [nativeRecord()];
      await auto.importAutoCheckIns(WORKER);
      expect(mockDb.calls).not.toContain('insert:auto-1');
      expect(lastAcks()).toEqual([{ id: 'auto-1', status: STATUS.QUEUED }]);
    });

    it('cancels it when the worker checked in by hand earlier while offline', async () => {
      mockDb.sessions.set('manual-1', localSession({ id: 'manual-1', start_time: `${TODAY}T07:30:00.000Z` }));
      mockDb.sessions.set('auto-1', localSession());
      mockNative.records = [nativeRecord()];

      await auto.importAutoCheckIns(WORKER);

      expect(mockDb.sessions.has('auto-1')).toBe(false);
      expect(mockDb.sessions.has('manual-1')).toBe(true);
      expect(mockDb.mirror.get('auto-1')).toBe(STATUS.CANCELLED);
      // Not acknowledged yet: the next import sees the native status 5.
      expect(lastAcks()).toEqual([]);

      await auto.importAutoCheckIns(WORKER);
      expect(lastAcks()).toEqual([{ id: 'auto-1', status: STATUS.CANCELLED }]);
      expect(mockDb.sessions.has('manual-1')).toBe(true);
    });

    it('waits for the server answer when the cancel comes too late', async () => {
      mockNative.cancelResult = false;
      mockDb.sessions.set('manual-1', localSession({ id: 'manual-1', start_time: `${TODAY}T07:30:00.000Z` }));
      mockNative.records = [nativeRecord()];

      await auto.importAutoCheckIns(WORKER);

      expect(mockDb.sessions.has('auto-1')).toBe(false);
      expect(mockDb.mirror.has('auto-1')).toBe(false);
      expect(lastAcks()).toEqual([]);
    });

    it('keeps it when the manual session started later', async () => {
      mockDb.sessions.set('manual-1', localSession({ id: 'manual-1', start_time: `${TODAY}T09:00:00.000Z` }));
      mockNative.records = [nativeRecord()];

      await auto.importAutoCheckIns(WORKER);

      expect(mockDb.sessions.has('auto-1')).toBe(true);
      expect(lastAcks()).toEqual([{ id: 'auto-1', status: STATUS.QUEUED }]);
    });

    it('ignores synced open sessions (the server decides about those)', async () => {
      mockDb.sessions.set('manual-1', localSession({ id: 'manual-1', start_time: `${TODAY}T07:30:00.000Z`, synced: true }));
      mockNative.records = [nativeRecord()];

      await auto.importAutoCheckIns(WORKER);

      expect(mockDb.sessions.has('auto-1')).toBe(true);
    });
  });

  describe('on the server (1)', () => {
    it('adds it as synced when the app never saw it queued', async () => {
      mockNative.records = [nativeRecord({ status: STATUS.ON_SERVER })];
      await auto.importAutoCheckIns(WORKER);
      expect(mockDb.sessions.get('auto-1')).toMatchObject({ synced: true, end_time: null });
      expect(mockDb.mirror.get('auto-1')).toBe(STATUS.ON_SERVER);
      expect(lastAcks()).toEqual([{ id: 'auto-1', status: STATUS.ON_SERVER }]);
    });

    it('marks the open local copy as synced', async () => {
      mockDb.sessions.set('auto-1', localSession());
      mockNative.records = [nativeRecord({ status: STATUS.ON_SERVER })];
      await auto.importAutoCheckIns(WORKER);
      expect(mockDb.sessions.get('auto-1')?.synced).toBe(true);
    });

    it('keeps an ended local copy unsynced so its end time is uploaded', async () => {
      mockDb.sessions.set('auto-1', localSession({ end_time: `${TODAY}T16:00:00.000Z` }));
      mockNative.records = [nativeRecord({ status: STATUS.ON_SERVER })];
      await auto.importAutoCheckIns(WORKER);
      expect(mockDb.sessions.get('auto-1')).toMatchObject({ synced: false, end_time: `${TODAY}T16:00:00.000Z` });
      expect(mockDb.mirror.get('auto-1')).toBe(STATUS.ON_SERVER);
    });
  });

  describe.each([
    ['refused (2)', STATUS.REFUSED],
    ['open session earlier (4)', STATUS.OPEN_SESSION_EARLIER],
  ])('%s', (_label, status) => {
    it('removes the open local copy', async () => {
      mockDb.sessions.set('auto-1', localSession());
      mockNative.records = [nativeRecord({ status })];
      await auto.importAutoCheckIns(WORKER);
      expect(mockDb.sessions.has('auto-1')).toBe(false);
      expect(mockDb.mirror.get('auto-1')).toBe(status);
      expect(lastAcks()).toEqual([{ id: 'auto-1', status }]);
    });

    it('keeps an ended local copy so the worked hours are uploaded', async () => {
      mockDb.sessions.set('auto-1', localSession({ end_time: `${TODAY}T16:00:00.000Z` }));
      mockNative.records = [nativeRecord({ status })];
      await auto.importAutoCheckIns(WORKER);
      expect(mockDb.sessions.get('auto-1')).toMatchObject({ synced: false, end_time: `${TODAY}T16:00:00.000Z` });
    });

    it('does not create a local copy', async () => {
      mockNative.records = [nativeRecord({ status })];
      await auto.importAutoCheckIns(WORKER);
      expect(mockDb.sessions.has('auto-1')).toBe(false);
    });
  });

  describe('already checked in (3)', () => {
    it('removes the local copy, even when ended', async () => {
      mockDb.sessions.set('auto-1', localSession({ end_time: `${TODAY}T16:00:00.000Z` }));
      mockNative.records = [nativeRecord({ status: STATUS.ALREADY_CHECKED_IN })];
      await auto.importAutoCheckIns(WORKER);
      expect(mockDb.sessions.has('auto-1')).toBe(false);
      expect(mockDb.mirror.get('auto-1')).toBe(STATUS.ALREADY_CHECKED_IN);
      expect(lastAcks()).toEqual([{ id: 'auto-1', status: STATUS.ALREADY_CHECKED_IN }]);
    });
  });

  describe('cancelled (5)', () => {
    it('removes the local copy', async () => {
      mockDb.sessions.set('auto-1', localSession());
      mockNative.records = [nativeRecord({ status: STATUS.CANCELLED })];
      await auto.importAutoCheckIns(WORKER);
      expect(mockDb.sessions.has('auto-1')).toBe(false);
      expect(mockDb.mirror.get('auto-1')).toBe(STATUS.CANCELLED);
    });

    it('keeps the session the app took over at check-out', async () => {
      mockDb.sessions.set('auto-1', localSession({ end_time: `${TODAY}T16:00:00.000Z` }));
      mockDb.mirror.set('auto-1', auto.APP_TAKEN_OVER);
      mockNative.records = [nativeRecord({ status: STATUS.CANCELLED })];

      await auto.importAutoCheckIns(WORKER);

      expect(mockDb.sessions.get('auto-1')).toMatchObject({ end_time: `${TODAY}T16:00:00.000Z`, synced: false });
      expect(mockDb.mirror.get('auto-1')).toBe(auto.APP_TAKEN_OVER);
      expect(lastAcks()).toEqual([{ id: 'auto-1', status: STATUS.CANCELLED }]);
    });
  });

  it("acknowledges another worker's check-ins without touching the database", async () => {
    mockNative.records = [nativeRecord({ id: 'other-1', workerId: 'worker-2' })];
    await auto.importAutoCheckIns(WORKER);
    expect(mockDb.sessions.size).toBe(0);
    expect(mockDb.mirror.size).toBe(0);
    expect(lastAcks()).toEqual([{ id: 'other-1', status: STATUS.QUEUED }]);
  });

  it('still acknowledges the other check-ins when one fails', async () => {
    mockNative.records = [nativeRecord({ id: 'broken' }), nativeRecord({ id: 'auto-2', status: STATUS.ON_SERVER })];
    mockDb.failIds.add('broken');

    await expect(auto.importAutoCheckIns(WORKER)).resolves.toBe(true);

    // The failed one stays unacknowledged, so the next import tries it again.
    expect(lastAcks()).toEqual([{ id: 'auto-2', status: STATUS.ON_SERVER }]);
    expect(mockDb.sessions.has('auto-2')).toBe(true);
  });

  it('runs one import at a time', async () => {
    let running = 0;
    let maxRunning = 0;
    mockNative.records = [nativeRecord()];
    mockNative.getAutoCheckIns = async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise(resolve => setTimeout(resolve, 10));
      running--;
      return mockNative.records.map(r => ({ ...r }));
    };

    await Promise.all([auto.importAutoCheckIns(WORKER), auto.importAutoCheckIns(WORKER), auto.importAutoCheckIns(WORKER)]);

    expect(maxRunning).toBe(1);
    expect(mockNative.acks).toHaveLength(3);
    expect(mockDb.calls.filter(c => c === 'insert:auto-1')).toHaveLength(1);
  });
});

// ---- refreshAutoCheckIn ---------------------------------------------------------------------------

describe('refreshAutoCheckIn', () => {
  it('sends the sites and assignments to the native code', async () => {
    await auto.refreshAutoCheckIn(IDENTITY);

    expect(mockNative.started).toHaveLength(1);
    const config = mockNative.started[0];
    expect(config).toMatchObject({
      workerId: WORKER,
      companyId: COMPANY,
      supabaseUrl: 'https://example.supabase.co',
      supabaseKey: 'publishable-key',
      deviceToken: 'token',
      deviceSecret: 'secret',
      today: TODAY,
      sitesWithSessionToday: [],
    });
    expect(config.sites).toEqual([
      { key: 'project:project-1', latitude: 48.2, longitude: 16.3, radius: 80, name: 'Site 1' },
      { key: 'common_location:yard-1', latitude: 47.1, longitude: 15.2, radius: 150, name: 'Yard' },
    ]);
    // The site without a location is left out, and so is its assignment.
    expect(config.assignments.map((a: Row) => a.id)).toEqual(['assignment-1', 'assignment-2']);
    expect(config.assignments[0]).toEqual({
      id: 'assignment-1',
      siteKey: 'project:project-1',
      assignedDate: TODAY,
      sortKey: 'a',
      refId: 'project-1',
      refType: 'project',
    });
  });

  it('lists sites that already had a session today, on the server or on the phone', async () => {
    mockServer.sessionsToday = [{ assignment_id: 'assignment-1' }];
    mockDb.sessions.set('local-1', localSession({ id: 'local-1', assignment_id: 'assignment-2' }));

    await auto.refreshAutoCheckIn(IDENTITY);

    expect([...mockNative.started[0].sitesWithSessionToday].sort()).toEqual(['common_location:yard-1', 'project:project-1']);
  });

  it('switches native monitoring off when the setting is off', async () => {
    mockServer.autoEnabled = false;
    await auto.refreshAutoCheckIn(IDENTITY);
    expect(mockNative.started).toHaveLength(0);
    expect(mockNative.stopCount).toBe(1);
    expect(mockStorage.get(auto.AUTO_CHECKIN_STORAGE_KEY)).toBe('false');
  });

  it('refreshes at most once a minute unless forced', async () => {
    await auto.refreshAutoCheckIn(IDENTITY);
    await auto.refreshAutoCheckIn(IDENTITY);
    expect(mockNative.started).toHaveLength(1);

    await auto.refreshAutoCheckIn(IDENTITY, { force: true });
    expect(mockNative.started).toHaveLength(2);
  });

  it.each([
    ['background location', () => { mockPermissions.background = false; }],
    ['notifications', () => { mockPermissions.notifications = false; }],
  ])('switches it off when the %s permission is missing', async (_label, revoke) => {
    revoke();
    await auto.refreshAutoCheckIn(IDENTITY);

    expect(mockNative.started).toHaveLength(0);
    expect(mockNative.stopCount).toBe(1);
    expect(mockServer.employeeUpdates).toEqual([{ auto_checkin_enabled: false, auto_checkout_enabled: false }]);
    expect(mockStorage.get(auto.AUTO_CHECKIN_STORAGE_KEY)).toBe('false');
    expect(mockStorage.has('auto_checkin_pending_off')).toBe(false);
    expect(mockToast.show).toHaveBeenCalledWith(expect.objectContaining({
      text1: 'nativeNotifications.autoCheckInDisabledTitle',
    }));
  });

  it('accepts provisional iOS notifications', async () => {
    mockPermissions.notifications = false;
    mockPermissions.iosStatus = 3; // PROVISIONAL
    await auto.refreshAutoCheckIn(IDENTITY);
    expect(mockNative.started).toHaveLength(1);
  });

  it('tells the server later when it had to switch off offline', async () => {
    // Online check says enabled, then the permission check fails while the network drops.
    mockPermissions.background = false;
    mockPermissions.onBackgroundCheck = () => { mockServer.offline = true; };

    await auto.refreshAutoCheckIn(IDENTITY);
    mockPermissions.onBackgroundCheck = null;

    expect(mockServer.employeeUpdates).toEqual([]);
    expect(mockStorage.get('auto_checkin_pending_off')).toBe(WORKER);

    // Back online with the permission granted again: the switch-off goes up first and wins.
    mockServer.offline = false;
    mockPermissions.background = true;
    await auto.refreshAutoCheckIn(IDENTITY, { force: true });

    expect(mockServer.employeeUpdates).toEqual([{ auto_checkin_enabled: false, auto_checkout_enabled: false }]);
    expect(mockStorage.has('auto_checkin_pending_off')).toBe(false);
    expect(mockNative.started).toHaveLength(0);
  });

  it('makes a native switch-off (missing permission) stick', async () => {
    mockNative.disabledReason = 'location_permission';
    await auto.refreshAutoCheckIn(IDENTITY);

    expect(mockNative.started).toHaveLength(0);
    expect(mockServer.employeeUpdates).toEqual([{ auto_checkin_enabled: false, auto_checkout_enabled: false }]);
    expect(mockNative.disabledReason).toBeNull();
    expect(mockToast.show).toHaveBeenCalledTimes(1);
  });

  it('does not switch it on after the worker signed out or another worker signed in', async () => {
    mockServer.signedInUserId = 'worker-2';
    await auto.refreshAutoCheckIn(IDENTITY);
    expect(mockNative.started).toHaveLength(0);
  });

  it('does not switch it back on when it was switched off during the refresh', async () => {
    mockServer.onGetSession = () => { void auto.disableAutoCheckIn(); };
    await auto.refreshAutoCheckIn(IDENTITY);
    expect(mockNative.started).toHaveLength(0);
  });

  it('does nothing without device credentials', async () => {
    await auto.refreshAutoCheckIn({ ...IDENTITY, deviceSecret: null });
    expect(mockNative.started).toHaveLength(0);
    expect(mockNative.stopCount).toBe(0);
  });

  it('uses the cached sites offline and refreshes again once online', async () => {
    const cachedSites = [{ key: 'project:project-1', latitude: 1, longitude: 2, radius: 80, name: 'Cached site' }];
    const cachedAssignments = [{ id: 'assignment-1', siteKey: 'project:project-1', assignedDate: TODAY, sortKey: 'a', refId: 'project-1', refType: 'project' }];
    mockStorage.set('auto_checkin_sites_cache', JSON.stringify({ workerId: WORKER, sites: cachedSites, assignments: cachedAssignments }));
    mockStorage.set(auto.AUTO_CHECKIN_STORAGE_KEY, 'true');
    mockDb.sessions.set('local-1', localSession({ id: 'local-1', assignment_id: 'assignment-1' }));
    mockServer.offline = true;

    await auto.refreshAutoCheckIn(IDENTITY);

    expect(mockNative.started).toHaveLength(1);
    expect(mockNative.started[0].sites).toEqual(cachedSites);
    expect(mockNative.started[0].assignments).toEqual(cachedAssignments);
    // Offline only the phone's own sessions count.
    expect(mockNative.started[0].sitesWithSessionToday).toEqual(['project:project-1']);

    // An offline refresh doesn't count for the once-a-minute limit.
    mockServer.offline = false;
    await auto.refreshAutoCheckIn(IDENTITY);
    expect(mockNative.started).toHaveLength(2);
    expect(mockNative.started[1].sites[0].name).toBe('Site 1');
  });

  it("doesn't use another worker's cached sites", async () => {
    await auto.refreshAutoCheckIn({ ...IDENTITY, workerId: 'worker-2' });
    mockServer.offline = true;
    mockStorage.set(auto.AUTO_CHECKIN_STORAGE_KEY, 'true');

    await auto.refreshAutoCheckIn(IDENTITY);

    expect(mockNative.started).toHaveLength(0);
  });

  it('keeps what native code has when offline with nothing cached', async () => {
    mockServer.offline = true;
    mockStorage.set(auto.AUTO_CHECKIN_STORAGE_KEY, 'true');
    await auto.refreshAutoCheckIn(IDENTITY);
    expect(mockNative.started).toHaveLength(0);
    expect(mockNative.stopCount).toBe(0);
  });
});

// ---- Enabling and permissions ---------------------------------------------------------------------

describe('prepareAutoCheckInEnable', () => {
  it('clears an earlier switch-off so the new consent applies', async () => {
    mockStorage.set('auto_checkin_pending_off', WORKER);
    mockNative.disabledReason = 'notification_permission';

    await auto.prepareAutoCheckInEnable();
    await auto.refreshAutoCheckIn(IDENTITY, { force: true });

    expect(mockStorage.has('auto_checkin_pending_off')).toBe(false);
    expect(mockNative.disabledReason).toBeNull();
    expect(mockNative.started).toHaveLength(1);
  });
});

describe('getAutoCheckInPermissions', () => {
  it('needs foreground before background location', async () => {
    mockPermissions.foreground = false;
    await expect(auto.getAutoCheckInPermissions()).resolves.toEqual({ location: false, notifications: true });
  });

  it('reports both when granted', async () => {
    await expect(auto.getAutoCheckInPermissions(true)).resolves.toEqual({ location: true, notifications: true });
  });
});

// ---- Automatic check-out --------------------------------------------------------------------------

const TOMORROW = moment().add(1, 'day').format('YYYY-MM-DD');

describe('refreshAutoCheckIn with automatic check-out', () => {
  it('sends the last site of each day, and only check-out when check-in is off', async () => {
    mockServer.autoEnabled = false;
    mockServer.autoCheckOutEnabled = true;
    mockServer.assignments.push(
      { id: 'assignment-4', assigned_date: TOMORROW, sort_key: 'b', ref_id: 'project-1', ref_type: 'project' },
      { id: 'assignment-5', assigned_date: TOMORROW, sort_key: 'a', ref_id: 'yard-1', ref_type: 'common_location' },
    );

    await auto.refreshAutoCheckIn(IDENTITY);

    expect(mockNative.started).toHaveLength(0);
    expect(mockNative.stopCount).toBe(1);
    expect(mockNative.checkOutConfigs).toHaveLength(1);
    const config = mockNative.checkOutConfigs[0];
    expect(config).toMatchObject({
      enabled: true,
      workerId: WORKER,
      supabaseUrl: 'https://example.supabase.co',
      supabaseKey: 'publishable-key',
      deviceToken: 'token',
      deviceSecret: 'secret',
    });
    // Today's last assignment (sort key c) has no location: no entry for today rather than an
    // earlier site. Tomorrow's last one is assignment-4 (sort key b), whatever the row order.
    expect(config.lastSites).toEqual([
      {
        assignedDate: TOMORROW,
        assignmentId: 'assignment-4',
        siteKey: 'project:project-1',
        latitude: 48.2,
        longitude: 16.3,
        radius: 80,
        name: 'Site 1',
      },
    ]);
  });

  it("uses today's last site when it has a location", async () => {
    mockServer.autoCheckOutEnabled = true;
    mockServer.assignments = mockServer.assignments.filter(a => a.id !== 'assignment-3');

    await auto.refreshAutoCheckIn(IDENTITY);

    expect(mockNative.started).toHaveLength(1);
    expect(mockNative.checkOutConfigs[0].lastSites).toEqual([
      expect.objectContaining({ assignedDate: TODAY, assignmentId: 'assignment-2', siteKey: 'common_location:yard-1', radius: 150 }),
    ]);
  });

  it('switches check-out off in native code when the setting is off', async () => {
    await auto.refreshAutoCheckIn(IDENTITY);
    expect(mockNative.started).toHaveLength(1);
    expect(mockNative.checkOutConfigs).toEqual([{ enabled: false }]);
  });

  it('switches both off when a permission is missing, naming what was on', async () => {
    mockServer.autoEnabled = false;
    mockServer.autoCheckOutEnabled = true;
    mockPermissions.notifications = false;

    await auto.refreshAutoCheckIn(IDENTITY);

    expect(mockServer.employeeUpdates).toEqual([{ auto_checkin_enabled: false, auto_checkout_enabled: false }]);
    expect(mockNative.checkOutConfigs.at(-1)).toEqual({ enabled: false });
    expect(mockStorage.get(auto.AUTO_CHECKOUT_STORAGE_KEY)).toBe('false');
    expect(mockToast.show).toHaveBeenCalledWith(expect.objectContaining({
      text1: 'nativeNotifications.autoCheckOutDisabledTitle',
    }));
  });

  it('names both when both were on', async () => {
    mockServer.autoCheckOutEnabled = true;
    mockPermissions.background = false;
    await auto.refreshAutoCheckIn(IDENTITY);
    expect(mockToast.show).toHaveBeenCalledWith(expect.objectContaining({
      text1: 'nativeNotifications.autoCheckInOutDisabledTitle',
    }));
  });

  it('uses the cached last sites offline', async () => {
    mockServer.autoCheckOutEnabled = true;
    mockServer.assignments = mockServer.assignments.filter(a => a.id !== 'assignment-3');
    await auto.refreshAutoCheckIn(IDENTITY);
    mockServer.offline = true;

    await auto.refreshAutoCheckIn(IDENTITY, { force: true });

    expect(mockNative.checkOutConfigs).toHaveLength(2);
    expect(mockNative.checkOutConfigs[1].lastSites).toEqual(mockNative.checkOutConfigs[0].lastSites);
  });

  it('disableAutoCheckOut leaves automatic check-in alone', async () => {
    await auto.disableAutoCheckOut();
    expect(mockNative.checkOutConfigs).toEqual([{ enabled: false }]);
    expect(mockNative.stopCount).toBe(0);
  });

  it('signing out switches both off and forgets the cached sites', async () => {
    await auto.refreshAutoCheckIn(IDENTITY);
    expect(mockStorage.has('auto_checkin_sites_cache')).toBe(true);

    await auto.disableAutomationOnSignOut();

    expect(mockNative.stopCount).toBeGreaterThanOrEqual(1);
    expect(mockNative.checkOutConfigs.at(-1)).toEqual({ enabled: false });
    expect(mockStorage.has('auto_checkin_sites_cache')).toBe(false);
    expect(mockStorage.has(auto.AUTO_CHECKIN_STORAGE_KEY)).toBe(false);
    expect(mockStorage.has(auto.AUTO_CHECKOUT_STORAGE_KEY)).toBe(false);
  });
});

const CHECKOUT_STATUS = { QUEUED: 0, ENDED: 1, REFUSED: 2, ALREADY_ENDED: 3 };
const END_TIME = `${TODAY}T15:58:00.000Z`;

function nativeCheckOut(overrides: Row = {}): Row {
  return {
    sessionId: 'session-1',
    status: CHECKOUT_STATUS.QUEUED,
    workerId: WORKER,
    assignmentId: 'assignment-2',
    endTime: END_TIME,
    ...overrides,
  };
}

describe('importAutoCheckOuts', () => {
  it('does nothing when native code has no check-outs', async () => {
    await expect(auto.importAutoCheckOuts(WORKER)).resolves.toBe(false);
    expect(mockNative.checkOutAcks).toHaveLength(0);
  });

  it.each([
    ['queued (0)', CHECKOUT_STATUS.QUEUED],
    ['ended on the server (1)', CHECKOUT_STATUS.ENDED],
  ])('%s: ends the local session and keeps its synced flag', async (_label, status) => {
    mockDb.sessions.set('session-1', localSession({ id: 'session-1', synced: true }));
    mockDb.sessions.set('session-2', localSession({ id: 'session-2', synced: false }));
    mockNative.checkOuts = [
      nativeCheckOut({ status }),
      nativeCheckOut({ sessionId: 'session-2', status }),
    ];

    await expect(auto.importAutoCheckOuts(WORKER)).resolves.toBe(true);

    expect(mockDb.sessions.get('session-1')).toMatchObject({ end_time: END_TIME, synced: true });
    expect(mockDb.sessions.get('session-2')).toMatchObject({ end_time: END_TIME, synced: false });
    expect(mockDb.checkOutMirror.get('session-1')).toBe(status);
    expect(mockNative.checkOutAcks.at(-1)).toEqual([
      { sessionId: 'session-1', status },
      { sessionId: 'session-2', status },
    ]);
  });

  it('does not overwrite an end time the worker already set', async () => {
    mockDb.sessions.set('session-1', localSession({ id: 'session-1', end_time: `${TODAY}T15:30:00.000Z` }));
    mockNative.checkOuts = [nativeCheckOut()];
    await auto.importAutoCheckOuts(WORKER);
    expect(mockDb.sessions.get('session-1')?.end_time).toBe(`${TODAY}T15:30:00.000Z`);
  });

  it('refused (2): reopens the session it ended', async () => {
    mockDb.sessions.set('session-1', localSession({ id: 'session-1', end_time: END_TIME, synced: true }));
    mockNative.checkOuts = [nativeCheckOut({ status: CHECKOUT_STATUS.REFUSED })];

    await auto.importAutoCheckOuts(WORKER);

    expect(mockDb.sessions.get('session-1')).toMatchObject({ end_time: null, synced: true });
    expect(mockDb.checkOutMirror.get('session-1')).toBe(CHECKOUT_STATUS.REFUSED);
  });

  it('refused (2): leaves a check-out by hand alone', async () => {
    mockDb.sessions.set('session-1', localSession({ id: 'session-1', end_time: `${TODAY}T16:30:00.000Z` }));
    mockNative.checkOuts = [nativeCheckOut({ status: CHECKOUT_STATUS.REFUSED })];
    await auto.importAutoCheckOuts(WORKER);
    expect(mockDb.sessions.get('session-1')?.end_time).toBe(`${TODAY}T16:30:00.000Z`);
  });

  it('already ended (3): changes nothing locally', async () => {
    mockDb.sessions.set('session-1', localSession({ id: 'session-1', synced: true }));
    mockNative.checkOuts = [nativeCheckOut({ status: CHECKOUT_STATUS.ALREADY_ENDED })];
    await auto.importAutoCheckOuts(WORKER);
    expect(mockDb.sessions.get('session-1')?.end_time).toBeNull();
    expect(mockDb.checkOutMirror.get('session-1')).toBe(CHECKOUT_STATUS.ALREADY_ENDED);
  });

  it("acknowledges another worker's check-outs without touching the database", async () => {
    mockDb.sessions.set('session-1', localSession({ id: 'session-1', worker_id: 'worker-2' }));
    mockNative.checkOuts = [nativeCheckOut({ workerId: 'worker-2' })];
    await auto.importAutoCheckOuts(WORKER);
    expect(mockDb.sessions.get('session-1')?.end_time).toBeNull();
    expect(mockDb.checkOutMirror.size).toBe(0);
    expect(mockNative.checkOutAcks.at(-1)).toEqual([{ sessionId: 'session-1', status: CHECKOUT_STATUS.QUEUED }]);
  });

  it('remembers check-outs of sessions the app does not have', async () => {
    mockNative.checkOuts = [nativeCheckOut()];
    await auto.importAutoCheckOuts(WORKER);
    expect(mockDb.sessions.size).toBe(0);
    expect(mockDb.checkOutMirror.get('session-1')).toBe(CHECKOUT_STATUS.QUEUED);
  });

  it('reports a pending check-out until the server has it', async () => {
    mockDb.sessions.set('session-1', localSession({ id: 'session-1', synced: true }));
    mockNative.checkOuts = [nativeCheckOut()];
    await auto.importAutoCheckOuts(WORKER);
    await expect(auto.hasPendingAutoCheckOut('session-1')).resolves.toBe(true);

    mockNative.checkOuts = [nativeCheckOut({ status: CHECKOUT_STATUS.ENDED })];
    await auto.importAutoCheckOuts(WORKER);
    await expect(auto.hasPendingAutoCheckOut('session-1')).resolves.toBe(false);
    await expect(auto.hasPendingAutoCheckOut('unknown')).resolves.toBe(false);
  });

  it('an auto check-in reaching the server keeps native code in charge of its automatic check-out', async () => {
    // Checked in automatically offline, then checked out automatically, then the check-in uploads.
    mockNative.records = [nativeRecord()];
    await auto.importAutoCheckIns(WORKER);
    mockNative.checkOuts = [nativeCheckOut({ sessionId: 'auto-1' })];
    await auto.importAutoCheckOuts(WORKER);
    expect(mockDb.sessions.get('auto-1')).toMatchObject({ end_time: END_TIME, synced: false });

    mockNative.records = [nativeRecord({ status: STATUS.ON_SERVER })];
    await auto.importAutoCheckIns(WORKER);

    // Synced: the app doesn't upload the end time itself (native code does, labelled auto).
    expect(mockDb.sessions.get('auto-1')).toMatchObject({ end_time: END_TIME, synced: true });
  });

  it('an ended auto check-in without an automatic check-out still uploads its end time from the app', async () => {
    mockDb.sessions.set('auto-1', localSession({ id: 'auto-1', end_time: `${TODAY}T16:00:00.000Z` }));
    mockNative.records = [nativeRecord({ status: STATUS.ON_SERVER })];
    await auto.importAutoCheckIns(WORKER);
    expect(mockDb.sessions.get('auto-1')?.synced).toBe(false);
  });
});
