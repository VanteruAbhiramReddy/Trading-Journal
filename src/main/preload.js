const { contextBridge, ipcRenderer } = require('electron');

async function invoke(channel, ...args) {
  const response = await ipcRenderer.invoke(channel, ...args);
  if (!response || response.ok !== true) {
    const err = new Error(
      response && response.error ? response.error : 'Operation failed.'
    );
    throw err;
  }
  return response.data;
}

contextBridge.exposeInMainWorld('api', {
  auth: {
    listLocalUsers: () => invoke('auth:listLocalUsers'),
    getCurrentUser: () => invoke('auth:getCurrentUser'),
    register: (payload) => invoke('auth:register', payload),
    login: (payload) => invoke('auth:login', payload),
    logout: () => invoke('auth:logout'),
    updateTheme: (theme) => invoke('auth:updateTheme', theme)
  },
  dashboard: {
    getSummary: () => invoke('dashboard:getSummary')
  },
  markets: {
    list: () => invoke('markets:list')
  },
  sessions: {
    list: (marketId) => invoke('sessions:list', marketId),
    create: (payload) => invoke('sessions:create', payload),
    update: (sessionId, data) => invoke('sessions:update', { sessionId, data }),
    delete: (sessionId) => invoke('sessions:delete', sessionId)
  },
  strategies: {
    getMarkets: () => invoke('strategy:getMarkets'),
    listAssets: () => invoke('strategy:listAssets'),
    createAsset: (name) => invoke('strategy:createAsset', { name }),
    listTimeframes: () => invoke('strategy:listTimeframes'),
    createTimeframe: (name) => invoke('strategy:createTimeframe', { name }),
    list: () => invoke('strategy:list'),
    get: (strategyId) => invoke('strategy:get', strategyId),
    create: (payload) => invoke('strategy:create', payload),
    update: (strategyId, data) => invoke('strategy:update', { strategyId, data }),
    delete: (strategyId) => invoke('strategy:delete', strategyId)
  },
  trades: {
    list: (filters) => invoke('trade:list', filters),
    stats: (filters) => invoke('trade:stats', filters),
    get: (tradeId) => invoke('trade:get', tradeId),
    create: (payload) => invoke('trade:create', payload),
    update: (tradeId, data) => invoke('trade:update', { tradeId, data }),
    delete: (tradeId) => invoke('trade:delete', tradeId),
    pickScreenshotFile: () => invoke('trade:pickScreenshotFile'),
    pickScreenshotFiles: () => invoke('trade:pickScreenshotFiles')
  },
  analytics: {
    getStrategyAnalytics: (query) => invoke('analytics:getStrategyAnalytics', query)
  },
  notes: {
    listCollections: () => invoke('notes:listCollections'),
    createCollection: (name) => invoke('notes:createCollection', { name }),
    deleteCollection: (collectionId) => invoke('notes:deleteCollection', collectionId),
    list: (searchOrOpts) => invoke('notes:list', searchOrOpts),
    get: (noteId) => invoke('notes:get', noteId),
    create: (payload) => invoke('notes:create', payload),
    update: (noteId, data) => invoke('notes:update', { noteId, data }),
    delete: (noteId) => invoke('notes:delete', noteId),
    pickImageFile: () => invoke('notes:pickImageFile'),
    pickImageFiles: () => invoke('notes:pickImageFiles')
  },
  data: {
    exportZip: () => invoke('data:exportZip'),
    pickImportFile: () => invoke('data:pickImportFile'),
    importFile: (payload) => invoke('data:importFile', payload)
  },
  system: {
    getInfo: () => invoke('system:getInfo'),
    createBackup: () => invoke('system:createBackup'),
    restoreBackup: (filename) => invoke('system:restoreBackup', filename),
    renameBackup: (filename, newName) => invoke('system:renameBackup', { filename, newName }),
    deleteBackup: (filename) => invoke('system:deleteBackup', filename),
    setBackupRetention: (count) => invoke('system:setBackupRetention', count),
    checkIntegrity: () => invoke('system:checkIntegrity')
  }
});
