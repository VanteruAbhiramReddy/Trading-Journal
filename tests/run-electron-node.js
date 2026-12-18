const { spawnSync } = require('child_process');
const path = require('path');

const electronBinary = require('electron');
const targetScript = process.argv[2] || path.join(__dirname, 'run-tests.js');

const res = spawnSync(electronBinary, [targetScript], {
  stdio: 'inherit',
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1'
  }
});

process.exit(res.status === null ? 1 : res.status);
