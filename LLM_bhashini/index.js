require('dotenv').config({ path: 'C:/Users/sriva/OneDrive/Desktop/HTML/LLM_bhasni/.env' });
const express = require('express');
const twilio = require('twilio');
const https = require('https');
const { OpenAI } = require('openai');
const { google } = require('googleapis');
const winston = require('winston');
const { Readable } = require('stream');
const fs = require('fs').promises;
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const axios = require('axios');

// Set ffmpeg path
ffmpeg.setFfmpegPath('C:/ProgramData/chocolatey/lib/ffmpeg/tools/ffmpeg/bin/ffmpeg.exe');

// Set up Winston logger
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.File({ filename: 'error.log', level: 'error', maxsize: 5242880 }),
    new winston.transports.File({ filename: 'combined.log', maxsize: 5242880 }),
    new winston.transports.Console()
  ]
});

logger.info('Starting server...');

// Initialize Express app
const app = express();
const port = process.env.PORT || 3000;

// Serve static files from the public directory for audio files
app.use('/audio', express.static(path.join(__dirname, 'public/audio')));

// Validate environment variables
const requiredEnvVars = [
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'WEBHOOK_URL',
  'OPENAI_API_KEY',
  'BHASHINI_API_KEY',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REFRESH_TOKEN'
];
const missingEnvVars = requiredEnvVars.filter((varName) => !process.env[varName]);

if (missingEnvVars.length > 0) {
  logger.error(`Missing required environment variables: ${missingEnvVars.join(', ')}`);
  process.exit(1);
}

// Initialize clients
const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const twilioClient = twilio(accountSid, authToken);
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Configure Google Drive API
const oAuth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  'http://localhost:3001/oauth2callback'
);
oAuth2Client.setCredentials({
  refresh_token: process.env.GOOGLE_REFRESH_TOKEN
});
const drive = google.drive({ version: 'v3', auth: oAuth2Client });

// Bhashini API Endpoints
const BHASHINI_PIPELINE_URL = 'https://dhruva-api.bhashini.gov.in/services/inference/pipeline';
const BHASHINI_ALD_URL = 'https://dhruva-api.bhashini.gov.in/services/inference/audiolangdetection';

// Bhashini service IDs
const bhashiniServiceIds = {
  langDetection: 'bhashini/iitmandi/audio-lang-detection/gpu',
  asr: 'ai4bharat/conformer-hi-gpu--t4',
  nmt: 'bhashini/iiith/nmt-all',
  tts: 'Bhashini/IITM/TTS'
};

// In-memory conversation history
const conversationHistory = {};

// Utility function to make an HTTPS POST request
function makePostRequest(url, data, headers, options = {}) {
  return new Promise((resolve, reject) => {
    const requestOptions = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(JSON.stringify(data)),
        ...headers
      },
      ...options
    };

    const req = https.request(url, requestOptions, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            if (options.responseType === 'arraybuffer') {
              resolve(body);
            } else {
              resolve(JSON.parse(body.toString()));
            }
          } catch (error) {
            reject(new Error('Failed to parse response: ' + error.message));
          }
        } else {
          logger.error('API request failed:', {
            status: res.statusCode,
            response: body.toString(),
            headers: res.headers
          });
          reject({
            status: res.statusCode,
            response: body.toString(),
            headers: res.headers
          });
        }
      });
    });

    req.on('error', (err) => reject(err));
    req.write(JSON.stringify(data));
    req.end();
  });
}

// Utility function to make an HTTPS GET request
function makeGetRequest(url, headers, options = {}) {
  return new Promise((resolve, reject) => {
    const requestOptions = {
      method: 'GET',
      headers: {
        ...headers
      },
      ...options
    };

    const req = https.request(url, requestOptions, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        if (res.statusCode >= 200 && res.statusCode < 300) {
          if (options.responseType === 'arraybuffer') {
            resolve(body);
          } else {
            try {
              resolve(JSON.parse(body.toString()));
            } catch (error) {
              reject(new Error('Failed to parse response: ' + error.message));
            }
          }
        } else {
          reject({ status: res.statusCode, response: body.toString() });
        }
      });
    });

    req.on('error', (err) => reject(err));
    req.end();
  });
}

// Function to convert audio to Bhashini-compatible format (16 kHz, 16-bit PCM, mono WAV)
async function convertAudio(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .audioFrequency(16000)
      .audioChannels(1)
      .audioCodec('pcm_s16le')
      .format('wav')
      .on('end', () => {
        logger.info(`Audio converted successfully: ${outputPath}`);
        resolve();
      })
      .on('error', (err) => {
        logger.error(`Error converting audio: ${err.message}`);
        reject(err);
      })
      .save(outputPath);
  });
}

// Process audio for Bhashini compatibility
async function processAudio(audioContent) {
  const inputPath = path.join(__dirname, 'public/audio', 'temp_input.wav');
  const outputPath = path.join(__dirname, 'public/audio', 'temp_output.wav');

  try {
    // Ensure the directory exists
    const dir = path.dirname(inputPath);
    if (!require('fs').existsSync(dir)) {
      require('fs').mkdirSync(dir, { recursive: true });
    }

    // Write the audio content to a temporary file
    await fs.writeFile(inputPath, Buffer.from(audioContent, 'base64'));
    logger.info(`Temporary audio file written: ${inputPath}`);

    // Convert the audio
    await convertAudio(inputPath, outputPath);

    // Read the converted audio
    const convertedAudio = await fs.readFile(outputPath);
    logger.info(`Converted audio read successfully: ${outputPath}`);

    // Clean up temporary files
    await fs.unlink(inputPath).catch(err => logger.warn(`Failed to delete temp input file: ${err.message}`));
    await fs.unlink(outputPath).catch(err => logger.warn(`Failed to delete temp output file: ${err.message}`));

    return convertedAudio.toString('base64');
  } catch (error) {
    logger.error(`Error processing audio: ${error.message}`);
    throw error;
  }
}

// Middleware
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Root endpoint
app.get('/', (req, res) => {
  res.status(200).send('Nyayaavaani Call Bot Server');
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).send('Server is running');
});

// Get latest audio file from public/audio
async function getLatestAudioUrl() {
  try {
    const audioDir = path.join(__dirname, 'public/audio');
    const files = await fs.readdir(audioDir);
    const wavFiles = await Promise.all(
      files
        .filter(file => file.endsWith('.wav'))
        .map(async file => ({
          file,
          mtime: (await fs.stat(path.join(audioDir, file))).mtime
        }))
    );

    // Sort the files by modification time
    wavFiles.sort((a, b) => b.mtime - a.mtime);

    if (wavFiles.length === 0) {
      logger.warn('No WAV files found in public/audio');
      return null;
    }

    const latestFile = wavFiles[0].file;
    const publicUrl = await uploadToGoogleDrive(
      await fs.readFile(path.join(audioDir, latestFile)),
      `test_${Date.now()}`
    );
    logger.info(`Latest audio URL: ${publicUrl}`);
    return publicUrl;
  } catch (error) {
    logger.error('Error fetching latest audio URL:', error.message);
    return null;
  }
}

// Test Bhashini Language Detection with the latest audio
app.get('/test-language', async (req, res) => {
  try {
    const audioUrl = await getLatestAudioUrl();
    if (!audioUrl) {
      return res.status(404).send('No audio recordings available to test language detection.');
    }

    const language = await detectLanguage(audioUrl);
    res.send(`Detected language: ${language}`);
  } catch (error) {
    logger.error('Language detection failed in /test-language:', {
      message: error.message,
      stack: error.stack
    });
    res.status(500).send('Language detection failed. Please check the server logs for more details.');
  }
});

// Test Bhashini STT with the latest audio
app.get('/test-stt', async (req, res) => {
  try {
    const audioDir = path.join(__dirname, 'public/audio');
    const files = await fs.readdir(audioDir);
    const wavFiles = await Promise.all(
      files
        .filter(file => file.endsWith('.wav'))
        .map(async file => ({
          file,
          mtime: (await fs.stat(path.join(audioDir, file))).mtime
        }))
    );

    wavFiles.sort((a, b) => b.mtime - a.mtime);
    if (wavFiles.length === 0) {
      return res.status(404).send('No audio recordings available to test STT.');
    }

    const latestFile = wavFiles[0].file;
    const filePath = path.join(audioDir, latestFile);
    const audioBuffer = await fs.readFile(filePath);
    const audioBase64 = await processAudio(audioBuffer.toString('base64'));

    const language = 'hi'; // Default language for testing
    const transcription = await speechToText(audioBase64, language);
    res.send(`Transcription: ${transcription}`);
  } catch (error) {
    logger.error('STT failed:', error.message);
    res.status(500).send('STT failed: ' + error.message);
  }
});

// Fetch conversation history from in-memory store
async function getConversationHistory(sessionId) {
  try {
    return conversationHistory[sessionId] || [];
  } catch (error) {
    logger.error('Error fetching conversation:', error);
    return [];
  }
}

// Store conversation history
async function storeConversation(sessionId, language, userQuery, botResponse) {
  try {
    if (!conversationHistory[sessionId]) {
      conversationHistory[sessionId] = [];
    }
    conversationHistory[sessionId].push({ language, userQuery, botResponse });
    logger.info(`Stored conversation for session ${sessionId}`);
  } catch (error) {
    logger.error('Error storing conversation:', error.message);
  }
}

// Upload audio file to Google Drive and return a public URL
async function uploadToGoogleDrive(audioBuffer, sessionId) {
  try {
    const fileName = `recording_${sessionId}_${Date.now()}.wav`;
    const filePath = path.join(__dirname, 'public/audio', fileName);

    // Save audioBuffer to a temporary file
    await fs.writeFile(filePath, audioBuffer);

    const fileMetadata = {
      name: fileName,
      mimeType: 'audio/wav',
      parents: ['root']
    };

    const media = {
      mimeType: 'audio/wav',
      body: require('fs').createReadStream(filePath)
    };

    // Upload file
    const uploadResponse = await drive.files.create({
      resource: fileMetadata,
      media: media,
      fields: 'id, webViewLink, webContentLink'
    });

    // Set public permissions
    await drive.permissions.create({
      fileId: uploadResponse.data.id,
      requestBody: {
        role: 'reader',
        type: 'anyone'
      }
    });

    // Get public URL
    const file = await drive.files.get({
      fileId: uploadResponse.data.id,
      fields: 'webViewLink, webContentLink'
    });

    // Clean up temporary file
    await fs.unlink(filePath);

    const publicUrl = file.data.webContentLink || file.data.webViewLink;
    logger.info(`Uploaded to Google Drive: ${publicUrl}`);
    return publicUrl;
  } catch (error) {
    logger.error('Error uploading to Google Drive:', {
      message: error.message,
      stack: error.stack
    });
    throw error;
  }
}

// Save audio file locally, re-encode to 16-bit PCM WAV at 16 kHz, and return the file path
async function saveAndEncodeAudio(audioData, sessionId, timestamp) {
  try {
    const baseFileName = `recording_${sessionId}_${timestamp}`;
    const fileName = `${baseFileName}.wav`;
    const filePath = path.join(__dirname, 'public/audio', fileName);
    const tempFilePath = path.join(__dirname, 'public/audio', `${baseFileName}_temp.wav`);

    const dir = path.dirname(filePath);
    if (!require('fs').existsSync(dir)) {
      require('fs').mkdirSync(dir, { recursive: true });
    }

    const buffer = Buffer.from(audioData);
    await fs.writeFile(filePath, buffer);
    logger.info(`Audio saved locally as WAV at: ${filePath}`);

    // await new Promise((resolve, reject) => {
    //   ffmpeg(filePath)
    //     .audioChannels(1)
    //     .audioFrequency(16000)
    //     .outputOptions('-acodec pcm_s16le')
    //     .toFormat('wav')
    //     .on('end', async () => {
    //       logger.info(`WAV file re-encoded to 16-bit PCM, 16 kHz at: ${tempFilePath}`);
    //       await fs.rename(tempFilePath, filePath);
    //       logger.info(`Replaced original file with re-encoded file at: ${filePath}`);
    //       resolve();
    //     })
    //     .on('error', (err) => {
    //       logger.error('Error re-encoding WAV file:', err.message);
    //       reject(err);
    //     })
    //     .save(tempFilePath);
    // });

    return filePath; // Return file path instead of buffer
  } catch (error) {
    logger.error('Error saving and encoding audio:', error.message);
    throw error;
  }
}

// Bhashini Language Detection with Retry Logic
// Function to detect language using Bhashini ALD
async function detectLanguage(audioUrl) {
    const aldPayload = {
        config: {
            serviceId:  bhashiniServiceIds.langDetection
        },
        audio: [
            {
                audioUri: audioUrl
            }
        ]
    };

    try {
        console.log(`Calling ALD API at ${BHASHINI_ALD_URL}`);
        console.log('ALD Payload:', JSON.stringify(aldPayload, null, 2)); // Debug: Log payload
        const response = await axios.post(BHASHINI_ALD_URL, aldPayload, {
            headers: {
                'Authorization': process.env.BHASHINI_API_KEY,
                'Content-Type': 'application/json'
            }
        });
        console.log('ALD Response:', JSON.stringify(response.data, null, 2)); // Debug: Log full response
        if (!response.data.output || !response.data.output[0]?.langPrediction[0]?.langCode) {
            throw new Error('Unexpected ALD response structure: ' + JSON.stringify(response.data));
        }
        return response.data.output[0].langPrediction[0].langCode;
    } catch (error) {
        console.error('Error in ALD:', {
            message: error.message,
            status: error.response?.status,
            data: error.response?.data
        });
        throw error;
    }
}

// Function to transcribe audio using Bhashini ASR
async function transcribeAudio(audioUrl, sourceLanguage) {
    const asrPayload = {
        pipelineTasks: [{
            taskType: 'asr',
            config: {
                language: {
                    sourceLanguage: sourceLanguage
                },
             //   serviceId: ASR_SERVICE_ID, // Uncommented and using the correct serviceId
                audioFormat: 'wav',
                samplingRate: 16000
            }
        }],
        inputData: {
            audio: [{
                audioUri: audioUrl
            }]
        }
    };

    try {
        console.log('ASR Payload:', JSON.stringify(asrPayload, null, 2)); // Debug: Log payload
        const response = await axios.post(BHASHINI_PIPELINE_URL, asrPayload, {
            headers: {
                'Authorization': process.env.BHASHINI_API_KEY,
                'Content-Type': 'application/json'
            }
        });
        console.log('ASR Response:', JSON.stringify(response.data, null, 2)); // Debug: Log full response
        return response.data.pipelineResponse[0].output[0].source;
    } catch (error) {
        console.error('Error in ASR:', {
            message: error.message,
            status: error.response?.status,
            data: error.response?.data
        });
        throw error;
    }
}


// Function to generate response using Azure OpenAI API
async function generateResponse(text) {
    try {
        console.log('Azure OpenAI Input:', text); // Debug: Log input
        const response = await client.chat.completions.create({
            model: modelName, // Use the deployment name
            messages: [
                { role: 'system', content: 'You are a helpful legal assistant specializing in Indian law. Provide accurate, concise, and empathetic answers.' },
                { role: 'user', content: text }
            ],
            max_tokens: 4096, // Updated to match reference code
            temperature: 1,
            top_p: 1 // Added to match reference code
        });
        console.log('Azure OpenAI Response:', JSON.stringify(response, null, 2)); // Debug: Log full response
        return response.choices[0].message.content.trim();
    } catch (error) {
        throw error;
    }
}

// Function to translate text using Bhashini NMT
async function translateText(text, sourceLanguage, targetLanguage) {
    const nmtPayload = {
        pipelineTasks: [{
            taskType: 'translation',
            config: {
                language: {
                    sourceLanguage: sourceLanguage,
                    targetLanguage: targetLanguage
                },
                serviceId: bhashiniServiceIds.nmt
            }
        }],
        inputData: {
            input: [{
                source: text
            }]
        }
    };

    try {
        console.log('NMT Payload:', JSON.stringify(nmtPayload, null, 2)); // Debug: Log payload
        const response = await axios.post(BHASHINI_PIPELINE_URL, nmtPayload, {
            headers: {
                'Authorization': process.env.BHASHINI_API_KEY,
                'Content-Type': 'application/json'
            }
        });
        console.log('NMT Response:', JSON.stringify(response.data, null, 2)); // Debug: Log full response
        return response.data.pipelineResponse[0].output[0].target;
    } catch (error) {
        console.error('Error in NMT:', {
            message: error.message,
            status: error.response?.status,
            data: error.response?.data
        });
        throw error;
    }
}


// Function to convert text to speech using Bhashini TTS
async function textToSpeech(text, targetLanguage) {
    // Shorten the text to avoid potential length issues
    const trimmedText = text.length > 100 ? text.substring(0, 200) + '...' : text;
    const ttsPayload = {
        pipelineTasks: [{
            taskType: 'tts',
            config: {
                language: {
                    sourceLanguage: targetLanguage
                },
                serviceId: bhashiniServiceIds.tts,
                gender: 'female',
                samplingRate: 8000
            }
        }],
        inputData: {
            input: [{
                source: trimmedText // Use the dynamic text input from Azure OpenAI
            }]
        }
    };

    try {
        console.log('TTS Payload:', JSON.stringify(ttsPayload, null, 2)); // Debug: Log payload
        const response = await axios.post(BHASHINI_PIPELINE_URL, ttsPayload, {
            headers: {
                'Authorization': process.env.BHASHINI_API_KEY,
                'Content-Type': 'application/json'
            }
        });
        console.log('TTS Response:', JSON.stringify(response.data, null, 2)); // Debug: Log full response
        return response.data.pipelineResponse[0].audio[0].audioContent;
    } catch (error) {
        console.error('Error in TTS:', {
            message: error.message,
            status: error.response?.status,
            data: error.response?.data
        });
        throw error;
    }
}

// Function to decode Base64 audio and save to file
async function saveAudioFromBase64(base64Audio, outputPath) {
    try {
        const audioBuffer = Buffer.from(base64Audio, 'base64');
        await fs.writeFile(outputPath, audioBuffer);
        console.log(`Audio saved to ${outputPath}`);
    } catch (error) {
        console.error('Error saving audio:', error.message);
        throw error;
    }
}


// Webhook endpoint
app.post('/webhook', twilio.webhook({
  validate: false,
  url: process.env.WEBHOOK_URL + '/webhook'
}), (req, res) => {
  logger.info('Incoming call:', req.body);
  const twiml = new twilio.twiml.VoiceResponse();

  twiml.say({
    voice: 'Polly.Aditi',
    language: 'en-IN'
  }, 'Namaste! Thank you for calling. I am your virtual assistant. Please state your query clearly after the beep and continue speaking for a few seconds.');

  twiml.record({
    action: '/process-query',
    method: 'POST',
    maxLength: 60,
    timeout: 10,
    playBeep: true,
    recordingStatusCallback: '/recording-status',
    recordingStatusCallbackMethod: 'POST'
  });

  twiml.say({
    voice: 'Polly.Aditi',
    language: 'en-IN'
  }, 'We did not receive any input. Please try again.');
  twiml.redirect('/webhook');

  res.type('text/xml');
  res.send(twiml.toString());
});

// Recording status endpoint
app.post('/recording-status', twilio.webhook({
  validate: false,
  url: process.env.WEBHOOK_URL + '/recording-status'
}), (req, res) => {
  logger.info('Recording status:', req.body);
  res.status(200).send('');
});

// Process query endpoint
app.post('/process-query', twilio.webhook({
  validate: false,
  url: process.env.WEBHOOK_URL + '/process-query'
}), async (req, res) => {
  logger.info('Processing query:', req.body);
  const twiml = new twilio.twiml.VoiceResponse();
  const sessionId = req.body.CallSid;
  const userInput = req.body.Digits;

  try {
    if (userInput === '2') {
      twiml.say({ voice: 'Polly.Aditi', language: 'en-IN' }, 'Thank you for calling Nyayavaani. Goodbye.');
      return res.type('text/xml').send(twiml.toString());
    }

    if (req.body.RecordingStatus === 'absent') {
      logger.error('Recording failed or no speech detected');
      twiml.say({ voice: 'Polly.Aditi', language: 'en-IN' }, 'Sorry, we couldn’t record your query. Please try again.');
      twiml.redirect('/webhook');
      return res.type('text/xml').send(twiml.toString());
    }

    const audioUrl = req.body.RecordingUrl;
    if (!audioUrl) {
      logger.error('No RecordingUrl provided by Twilio');
      twiml.say({ voice: 'Polly.Aditi', language: 'en-IN' }, 'Sorry, no audio was received. Please try again.');
      twiml.redirect('/webhook');
      return res.type('text/xml').send(twiml.toString());
    }

    let publicAudioUrl, audioFilePath;
    try {
      const audioResponse = await makeGetRequest(audioUrl, {
        Authorization: `Basic ${Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64')}`
      }, { responseType: 'arraybuffer' });

      const timestamp = Date.now();
      audioFilePath = await saveAndEncodeAudio(audioResponse, sessionId, timestamp);

      publicAudioUrl = await uploadToGoogleDrive(
        await fs.readFile(audioFilePath),
        sessionId
      );
      logger.info(`Public audio URL: ${publicAudioUrl}`);
    } catch (error) {
      logger.error('Error processing audio or uploading to Google Drive:', {
        message: error.message,
        stack: error.stack
      });
      twiml.say({ voice: 'Polly.Aditi', language: 'en-IN' }, 'Sorry, there was an issue processing your audio. Please try again.');
      twiml.redirect('/webhook');
      return res.type('text/xml').send(twiml.toString());
    }

    // Detect language
    let language = await detectLanguage(publicAudioUrl);
    if (!language) {
      logger.warn('Language detection failed completely, defaulting to "en"');
      language = 'en';
      twiml.say({ voice: 'Polly.Aditi', language: 'en-IN' }, 'Sorry, I couldn’t detect the language. Defaulting to English.');
    }
    logger.info(`Language detection successful: ${language}`);

    // Transcribe audio
    let userQuery;
    try {
      const audioBuffer = await fs.readFile(audioFilePath);
      const audioBase64 = await processAudio(audioBuffer.toString('base64'));
      userQuery = await speechToText(audioBase64, language);
      if (!userQuery) {
        throw new Error('No transcription returned');
      }
      logger.info(`Transcription successful: ${userQuery}`);
    } catch (error) {
      logger.error('Speech-to-text failed:', {
        message: error.message,
        stack: error.stack
      });
      twiml.say({ voice: 'Polly.Aditi', language: 'en-IN' }, 'Sorry, I could not understand your query. Please try again.');
      twiml.redirect('/webhook');
      return res.type('text/xml').send(twiml.toString());
    } finally {
      // Clean up local audio file
      if (audioFilePath) {
        await fs.unlink(audioFilePath).catch(err => logger.warn(`Failed to delete audio file: ${err.message}`));
      }
    }

    // Process with LLM
    const history = await getConversationHistory(sessionId);
    const botResponse = await processWithLLM(userQuery, language, history);

    // Convert response to speech
    let audioUrlResponse;
    try {
      audioUrlResponse = await textToSpeech(botResponse, language, 'hi');
      if (!audioUrlResponse) {
        throw new Error('TTS failed');
      }
    } catch (error) {
      logger.warn('TTS failed, falling back to Polly:', {
        message: error.message,
        stack: error.stack
      });
      twiml.say({ voice: 'Polly.Aditi', language: 'en-IN' }, botResponse);
    }

    if (audioUrlResponse) {
      twiml.play(audioUrlResponse);
    }

    await storeConversation(sessionId, language, userQuery, botResponse);
    twiml.say({ voice: 'Polly.Aditi', language: 'en-IN' }, 'Do you have another query? Please speak after the beep.');
    twiml.record({
      action: '/process-query',
      method: 'POST',
      maxLength: 60,
      timeout: 10,
      playBeep: true,
      recordingStatusCallback: '/recording-status',
      recordingStatusCallbackMethod: 'POST'
    });

    twiml.redirect('/webhook');
    return res.type('text/xml').send(twiml.toString());
  } catch (error) {
    logger.error('Error processing query:', {
      message: error.message,
      stack: error.stack
    });
    twiml.say({ voice: 'Polly.Aditi', language: 'en-IN' }, 'An error occurred. Please try again.');
    twiml.redirect('/webhook');
    return res.type('text/xml').send(twiml.toString());
  }
});

// Exit endpoint
app.post('/exit', twilio.webhook({
  validate: false,
  url: process.env.WEBHOOK_URL + '/exit'
}), (req, res) => {
  const twiml = new twilio.twiml.VoiceResponse();
  twiml.say({ voice: 'Polly.Aditi', language: 'en-IN' }, 'Thank you for calling Nyayavaani. Goodbye.');
  twiml.hangup();
  res.type('text/xml');
  res.send(twiml.toString());
});

// Delete old audio files
async function deleteOldAudioFiles() {
  try {
    const audioDir = path.join(__dirname, 'public/audio');
    const files = await fs.readdir(audioDir);
    const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;

    for (const file of files) {
      if (file.endsWith('.wav')) {
        const filePath = path.join(audioDir, file);
        const stats = await fs.stat(filePath);
        if (stats.mtimeMs < oneDayAgo) {
          await fs.unlink(filePath);
          logger.info(`Deleted old audio file: ${filePath}`);
        }
      }
    }
  } catch (error) {
    logger.error('Error deleting old audio files:', error);
  }
}

// Schedule cleanup every 24 hours
setInterval(deleteOldAudioFiles, 24 * 60 * 60 * 1000);

// Start the server
app.listen(port, () => {
  logger.info(`Server running on port ${port}`);
  logger.info(`Webhook URL: ${process.env.WEBHOOK_URL}/webhook`);
  logger.info('Server is ready to receive Twilio webhook requests.');
});

// Keep-alive log
setInterval(() => {
  logger.info('Server is still running at', new Date().toISOString());
}, 300000);

// Error handling
process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception:', err);
});

process.on('SIGTERM', () => {
  logger.info('Shutting down server...');
  process.exit(0);
});