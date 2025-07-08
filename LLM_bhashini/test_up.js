const fs = require('fs').promises;
const { uploadToGoogleDrive } = require('./index.js');

async function testUpload() {
  const audioBuffer = await fs.readFile('C:\Users\sriva\OneDrive\Desktop\HTML\LLM_bhasni\public\audio\recording_CA4e5f66d25ab3891f24f6278171465f75_1749033577211_original.wav'); // Replace with the actual path
  const publicUrl = await uploadToGoogleDrive(audioBuffer, 'test-session');
  console.log('Public URL:', publicUrl);
}

testUpload();