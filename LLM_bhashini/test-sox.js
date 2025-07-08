const Sox = require('sox-audio');

const sox = new Sox();

// Test if SoX is accessible by running a simple command
sox.on('error', (err) => {
  console.error('SoX Error:', err.message);
});

sox.on('end', () => {
  console.log('SoX command completed successfully');
});

// Since --version doesn't need input/output files, let's run a dummy command
// We'll use SoX's help command as a test
sox.global(['--help']); // Set a global parameter to test
sox.run();

console.log('Attempting to run SoX command...');