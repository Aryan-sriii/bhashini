all these codes are connected to each other
to run all of them please go through the proccess written below



Nyayaavaani - Legal Assistant Voice and Chat Bot
Nyayaavaani is a legal assistant application that provides voice and chat-based legal query support, specializing in Indian law. It integrates Twilio for voice call handling, Bhashini APIs for speech-to-text (STT), text-to-speech (TTS), and language detection, OpenAI for natural language processing, Google Drive for audio storage, and MongoDB for conversation history. The system includes a file uploader, a callbot for handling voice queries, and a chatbot for text-based interactions.
This README provides detailed instructions to set up and run the project components, including the file uploader, callbot, and chatbot.
Table of Contents

Prerequisites
Project Structure
Setup Instructions
Environment Variables
Install Dependencies
Directory Setup


Running the File Uploader
Running the Callbot
Running the Chatbot
Testing the Application
Troubleshooting
Logs
Contributing
License

Prerequisites
Before setting up the project, ensure you have the following installed and configured:

Node.js: Version 16.x or higher (download from nodejs.org).
FFmpeg: Required for audio processing. Install via:
Windows: Use Chocolatey (choco install ffmpeg) or download from FFmpeg.
Linux: sudo apt-get install ffmpeg
macOS: brew install ffmpeg


MongoDB: A running MongoDB instance (local or cloud, e.g., MongoDB Atlas).
Twilio Account: For voice call handling. Sign up at twilio.com.
Bhashini API Key: For STT, TTS, and language detection. Obtain from Bhashini.
OpenAI API Key: For LLM processing. Sign up at openai.com.
Google Drive API Credentials: For audio storage. Set up via Google Cloud Console.
Git: For cloning the repository (optional).
ngrok (optional): For exposing your local server to Twilio webhooks during development.

Project Structure
nyayaavaani/
├── public/
│   ├── audio/              # Stores temporary audio files
├── .env                    # Environment variables
├── index.js                # Main server file (callbot)
├── file-uploader.js        # File uploader script (for Google Drive uploads)
├── chatbot.js              # Chatbot server (text-based interface)
├── error.log               # Error logs
├── combined.log            # General logs
├── package.json            # Node.js dependencies
└── README.md               # This file

Setup Instructions
Environment Variables

Create a .env file in the project root directory (nyayaavaani/).
Add the following environment variables, replacing placeholders with your actual credentials:

TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=your_twilio_auth_token
WEBHOOK_URL=https://your-server-url
OPENAI_API_KEY=sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
BHASHINI_API_KEY=y2WxFt5E0WUR2xXpTYp7wGich5vuicaR4sjutFe81XHHaKasuHTokMrrE4va4b1F
MONGODB_URI=mongodb://localhost:27017/nyayaavaani
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
GOOGLE_REFRESH_TOKEN=your_google_refresh_token
PORT=3000


TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN: Find these in the Twilio Console.
WEBHOOK_URL: The public URL for your server (use ngrok for local development, e.g., https://abc123.ngrok.io).
OPENAI_API_KEY: Obtain from OpenAI.
BHASHINI_API_KEY: Obtain from Bhashini.
MONGODB_URI: Your MongoDB connection string (local or cloud).
GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN: Set up in Google Cloud Console (enable Drive API).
PORT: The port for the server (default: 3000).

Install Dependencies

Clone the repository (if applicable):
git clone <repository-url>
cd nyayaavaani


Install Node.js dependencies:
npm install express twilio mongodb openai googleapis winston fluent-ffmpeg dotenv


Verify FFmpeg installation:
ffmpeg -version

Ensure it returns the FFmpeg version details.


Directory Setup

Create the public/audio/ directory for storing temporary audio files:
mkdir -p public/audio


Ensure the .env file is in the project root and not tracked by Git (add .env to .gitignore).


Running the File Uploader
The file uploader (file-uploader.js) handles uploading audio files to Google Drive, used by the callbot to store recordings.

Create file-uploader.js (if not already present):
require('dotenv').config();
const { google } = require('googleapis');
const fs = require('fs');
const { Readable } = require('stream');
const winston = require('winston');

const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
  transports: [
    new winston.transports.File({ filename: 'error.log', level: 'error', maxsize: 5242880 }),
    new winston.transports.File({ filename: 'combined.log', maxsize: 5242880 }),
    new winston.transports.Console()
  ]
});

const oAuth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  'http://localhost:3001/oauth2callback'
);
oAuth2Client.setCredentials({
  refresh_token: process.env.GOOGLE_REFRESH_TOKEN
});
const drive = google.drive({ version: 'v3', auth: oAuth2Client });

async function uploadToGoogleDrive(audioData, fileName) {
  try {
    const fileMetadata = {
      name: fileName,
      mimeType: 'audio/wav'
    };
    const buffer = Buffer.from(audioData);
    const stream = new Readable();
    stream.push(buffer);
    stream.push(null);

    const media = {
      mimeType: 'audio/wav',
      body: stream
    };

    const file = await drive.files.create({
      resource: fileMetadata,
      media: media,
      fields: 'id'
    });

    await drive.permissions.create({
      fileId: file.data.id,
      requestBody: { role: 'reader', type: 'anyone' }
    });

    const publicUrl = `https://drive.google.com/uc?export=download&id=${file.data.id}`;
    logger.info(`Uploaded file ${fileName} to Google Drive: ${publicUrl}`);
    return publicUrl;
  } catch (error) {
    logger.error('Google Drive upload error:', {
      message: error.message,
      response: error.response?.data
    });
    throw error;
  }
}

// Example usage (run standalone for testing)
async function testUpload() {
  try {
    const audioData = fs.readFileSync('test.wav'); // Replace with path to a test WAV file
    const publicUrl = await uploadToGoogleDrive(audioData, 'test_audio.wav');
    console.log(`File uploaded: ${publicUrl}`);
  } catch (error) {
    console.error('Upload failed:', error.message);
  }
}

if (require.main === module) {
  testUpload();
}

module.exports = { uploadToGoogleDrive };


Test the File Uploader:

Create a test WAV file (test.wav) or use an existing one.
Run the script:node file-uploader.js


Check the combined.log for the Google Drive URL or error.log for issues.
Verify the file appears in your Google Drive.


Integration: The file uploader is called by index.js (callbot) to store audio recordings. No separate server is needed unless you want to run it independently.


Running the Callbot
The callbot (index.js) handles voice queries via Twilio, using Bhashini for STT and TTS, OpenAI for query processing, and MongoDB for conversation history.

Ensure Dependencies: Verify all dependencies are installed (see Install Dependencies).

Set Up Twilio Webhook:

In the Twilio Console, configure your phone number's webhook to point to https://your-server-url/webhook (use ngrok for local development):ngrok http 3000

Copy the ngrok URL (e.g., https://abc123.ngrok.io) and update .env with WEBHOOK_URL=https://abc123.ngrok.io.
Set the webhook for Voice to POST to /webhook.


Start the Callbot Server:
node index.js


The server runs on the port specified in .env (default: 3000).
Check combined.log for startup messages and error.log for errors.


Test the Callbot:

Call your Twilio phone number.
After the greeting, speak a legal query (e.g., "What are the divorce laws in India?").
The system will detect the language, transcribe the query, process it with OpenAI, and respond with TTS.
Check logs for the conversation flow.



Running the Chatbot
The chatbot (chatbot.js) provides a text-based interface for legal queries, using OpenAI for processing and MongoDB for history. Below is a sample implementation (create if not present):

Create chatbot.js:
require('dotenv').config();
const express = require('express');
const { MongoClient } = require('mongodb');
const { OpenAI } = require('openai');
const winston = require('winston');

const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
  transports: [
    new winston.transports.File({ filename: 'error.log', level: 'error', maxsize: 5242880 }),
    new winston.transports.File({ filename: 'combined.log', maxsize: 5242880 }),
    new winston.transports.Console()
  ]
});

const app = express();
const port = process.env.CHATBOT_PORT || 3001;
const mongoClient = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 10 });
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const DB_NAME = 'nyayaavaani';

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// MongoDB connection
let db;
async function connectMongo() {
  if (!db) {
    await mongoClient.connect();
    db = mongoClient.db(DB_NAME);
  }
  return db;
}

// Store conversation history
async function storeConversation(sessionId, language, userQuery, botResponse) {
  try {
    const db = await connectMongo();
    await db.collection('conversations').updateOne(
      { sessionId },
      { $push: { history: { userQuery, botResponse, language, timestamp: new Date() } } },
      { upsert: true }
    );
    logger.info(`Stored conversation for session ${sessionId}`);
  } catch (error) {
    logger.error('MongoDB store error:', error);
  }
}

// Fetch conversation history
async function getConversationHistory(sessionId) {
  try {
    const db = await connectMongo();
    const convo = await db.collection('conversations').findOne({ sessionId });
    return convo ? convo.history : [];
  } catch (error) {
    logger.error('MongoDB fetch error:', error);
    return [];
  }
}

// Process query with OpenAI
async function processWithLLM(query, language, history) {
  const languageMap = { 'hi': 'Hindi', 'ta': 'Tamil', 'en': 'English' };
  const langName = languageMap[language] || 'English';
  const systemPrompt = `
    You are Nyayaavaani, a legal assistant specializing in Indian law. Respond in ${langName} with accurate, concise, and empathetic answers to legal queries. Use simple language unless technical details are requested. Maintain context from previous interactions: ${JSON.stringify(history)}.
  `;
  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o',
      messages: [
        { role: 'system', content: systemPrompt },
        ...history.map(h => [
          { role: 'user', content: h.userQuery },
          { role: 'assistant', content: h.botResponse }
        ]).flat(),
        { role: 'user', content: query }
      ]
    });
    return response.choices[0].message.content;
  } catch (error) {
    logger.error('OpenAI error:', error.message);
    return `Sorry, I encountered an issue processing your query in ${langName}. Please try again.`;
  }
}

// Chat endpoint
app.post('/chat', async (req, res) => {
  const { query, sessionId, language = 'en' } = req.body;
  if (!query || !sessionId) {
    return res.status(400).json({ error: 'Query and sessionId are required' });
  }
  try {
    const history = await getConversationHistory(sessionId);
    const response = await processWithLLM(query, language, history);
    await storeConversation(sessionId, language, query, response);
    res.json({ response });
  } catch (error) {
    logger.error('Chat error:', error.message);
    res.status(500).json({ error: 'Failed to process query' });
  }
});

// Start server
app.listen(port, () => {
  logger.info(`Chatbot server running on port ${port}`);
});


Update .env:Add CHATBOT_PORT=3001 to your .env file to run the chatbot on a different port than the callbot.

Run the Chatbot:
node chatbot.js


The server runs on port 3001 (or as specified in CHATBOT_PORT).
Check logs for startup messages.


Test the Chatbot:

Send a POST request to http://localhost:3001/chat:curl -X POST http://localhost:3001/chat \
-H "Content-Type: application/json" \
-d '{"query":"What are the divorce laws in India?","sessionId":"test123","language":"en"}'


Verify the response contains the OpenAI-generated answer.
Check MongoDB (conversations collection) for stored history.



Testing the Application

File Uploader:

Run node file-uploader.js with a test WAV file.
Verify the file is uploaded to Google Drive and a public URL is logged.


Callbot:

Start the server (node index.js).
Use ngrok to expose your local server: ngrok http 3000.
Update Twilio webhook with the ngrok URL (/webhook).
Call the Twilio number, speak a query, and listen for the response.
Check logs for language detection, transcription, and TTS details.


Chatbot:

Start the server (node chatbot.js).
Send a test POST request to /chat.
Verify the response and check MongoDB for conversation history.


Endpoints:

/health: GET http://localhost:3000/health (returns "Server is running").
/test-mongo: GET http://localhost:3000/test-mongo (tests MongoDB connection).
/test-language: GET http://localhost:3000/test-language (tests Bhashini language detection).
/test-stt: GET http://localhost:3000/test-stt (tests Bhashini STT).
/test-tts: GET http://localhost:3000/test-tts (tests Bhashini TTS).



Troubleshooting

Twilio 405 Error: If you see a "405 Method Not Allowed" error, ensure the RecordingUrl is fetched with a GET request (makeGetRequest). Verify TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN.
Bhashini API Errors:
Check BHASHINI_API_KEY is valid.
Ensure audio is 16-bit PCM WAV at 16 kHz (handled by saveAndEncodeAudio).
Contact Bhashini support if 500 errors persist.


MongoDB Connection: Verify MONGODB_URI and ensure the MongoDB server is running.
Google Drive Upload: Check GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN. Ensure the Drive API is enabled.
Logs: Check error.log for errors and combined.log for debug information.
ngrok: Ensure ngrok is running and the webhook URL is updated in Twilio.

Logs

combined.log: General server activity, including successful operations.
error.log: Errors during API calls, audio processing, or database operations.
Enable debug logging in index.js by setting logger.level = 'debug' for detailed request/response logs.

Contributing
Contributions are welcome! Please:

Fork the repository.
Create a feature branch (git checkout -b feature-name).
Commit changes (git commit -m "Add feature").
Push to the branch (git push origin feature-name).
Open a pull request.

License
This project is licensed under the MIT License.
