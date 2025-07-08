const fs = require('fs').promises;

async function encodeToBase64() {
  try {
    const audioBuffer = await fs.readFile('C:/Users/sriva/Downloads/recording_CA219f29b39ebebf1c857181c0389a86c8_1749125646486 (1).wav');
    const base64String = audioBuffer.toString('base64');
    await fs.writeFile('base64_output_clean.txt', base64String);
    console.log('Base64 string saved to base64_output_clean.txt');
  } catch (error) {
    console.error('Error encoding file to base64:', error.message);
  }
}

encodeToBase64();