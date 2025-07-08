import express from 'express';
import cors from 'cors';
import fileUpload from 'express-fileupload';
import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { promises as fs } from 'fs';
import path from 'path';
import { AzureOpenAI } from 'openai';
import ngrok from 'ngrok';
import dotenv from 'dotenv';

dotenv.config();

// Initialize Express app
const app = express();
app.use(cors());
app.use(express.json());
app.use(fileUpload({ limits: { fileSize: 100 * 2500 * 2500 } })); // 10MB limit
app.use(express.static(path.join('C:/Users/sriva/OneDrive/Desktop/HTML/fileupload/tmp')));
app.use('/tmp', (req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  express.static(path.join('C:/Users/sriva/OneDrive/Desktop/HTML/fileupload/tmp'))(req, res, next);
});

// Serve index.html at root
app.get('/', (req, res) => {
  console.log('Serving index.html');
  res.sendFile(path.join('C:/Users/sriva/OneDrive/Desktop/HTML/ooooooo/index.html'));
});

// --- CONFIGURATION ---
const BHASHINI_API_URL = "https://dhruva-api.bhashini.gov.in/services/inference/pipeline";
const BHASHINI_API_KEY = "y2WxFt5E0WUR2xXpTYp7wGich5vuicaR4sjutFe81XHHaKasuHTokMrrE4va4b1F";
const BHASHINI_USER_ID = "4d34c2c72eca4267b4d11888578bc4b4";
const OCR_SERVICE_ID = "bhashini/iiith-ocr-pt-all" //for printed text 
const TLD_SERVICE_ID = "bhashini/indic-lang-detection-all";
const NMT_SERVICE_ID = "bhashini/iiith/nmt-all";

// Azure Open AI Configuration
const apiKey = '2cLs6HuqI22K6Lul7OLlZJYs8gfTcgIYg75ndxDwQbLlNJXBByhJJQQJ99BFAC77bzfXJ3w3AAABACOGXIwN';
const apiVersion = "2024-04-01-preview";
const endpoint = "https://callbot-openai-resource.openai.azure.com/";
const modelName = "gpt-4o-mini";
const deployment = "gptforcallbot";

const options = { endpoint, apiKey, deployment, apiVersion };

const client = new AzureOpenAI(options);
// --- GLOBAL VARIABLES ---
let currentSummary = "";
let ngrokUrl = "";

// --- TEXT EXTRACTION FUNCTIONS ---
async function bhashiniOCR(filePath, sourceLang = 'hi') {
  try {
    const fileName = path.basename(filePath);
    const imageUri = `${ngrokUrl}/tmp/${fileName}`;

    const ocrpayload = {
      pipelineTasks: [
        {
          taskType: "ocr",
          config: {
            language: { sourceLanguage: sourceLang },
            serviceId: OCR_SERVICE_ID
          }
        }
      ],
      inputData: {
        image: [{ imageUri }]
      }
    };

    console.log("Bhashini OCR payload:", JSON.stringify(ocrpayload, null, 2));

    const response = await axios.post(BHASHINI_API_URL, ocrpayload, {
      headers: {
                'Authorization': BHASHINI_API_KEY,
                'Content-Type': 'application/json'
            }
    });

    console.log("Bhashini OCR response:", JSON.stringify(response.data, null, 2));

    if (response.status === 200 && response.data.pipelineResponse) {
      const result = response.data.pipelineResponse[0];
      if (result.output) {
        return Array.isArray(result.output) ? result.output.map(item => item.source || "").join("\n") : result.output.source || "";
      }
      throw new Error("Unexpected OCR response format: " + JSON.stringify(result));
    }
    throw new Error(`OCR Failed: ${JSON.stringify(response.data)}`);
  } catch (error) {
    //console.error("Bhashini OCR error:", error.message, error.response?.data || "");
    throw error;
  } finally {
    // Move cleanup here to ensure file persists during OCR request
    try {
      await fs.unlink(filePath);
    // console.log(`Deleted temporary file: ${filePath}`);
    } catch (err) {
     //  console.error("Failed to delete temporary file:", err.message);
    }
  }
}

async function extractText(file) {
  const filePath = file.path;
  const fileType = path.extname(filePath).toLowerCase().replace('.', '');
  if (['png', 'jpg', 'jpeg', 'pdf'].includes(fileType)) {
    return await bhashiniOCR(filePath);
  }
  // throw new Error("Unsupported file type.");
}

// // --- BHASHINI LANGUAGE DETECTION & TRANSLATION ---
async function detectLanguage(text) {
  try {
    const payload = {
      pipelineTasks: [
        {
          taskType: "txt-lang-detection",
          config: {
            serviceId: TLD_SERVICE_ID
          }
        }
      ],
      inputData: {
        input: [{ source: text }]
      }
    };

    console.log("Bhashini TLD payload:", JSON.stringify(payload, null, 2));

    const response = await axios.post(BHASHINI_API_URL, payload, {
      headers: {
                'Authorization': BHASHINI_API_KEY,
                'Content-Type': 'application/json'
            }
    });

    console.log("Bhashini TLD response:", JSON.stringify(response.data, null, 2));

    if (response.status === 200 && response.data.pipelineResponse) {
      const result = response.data.pipelineResponse[0];
      return result.output[0]?.langPrediction[0]?.langCode || 'en';
    }
    throw new Error(`Language detection failed: ${JSON.stringify(response.data)}`);
  } catch (error) {
    //console.error("TLD error:", error.message, error.response?.data || "");
    return 'en'; // Fallback
  }
}

async function translateText(text, sourceLang, targetLang) {
  try {
    const payload = {
      pipelineTasks: [{
        taskType: "translation",
        config: {
          language: {
            targetLanguage: sourceLang,
            sourceLanguage: targetLang
          },
          serviceId: NMT_SERVICE_ID
        }
      }],
      inputData: { input: [{ source: text }] }
    };

    console.log("Bhashini translation payload:", JSON.stringify(payload, null, 2));

    const response = await axios.post(BHASHINI_API_URL, payload, {
      headers: {
        
        "Authorization": BHASHINI_API_KEY,
        'Content-Type': 'application/json'
      }
    });

    console.log("Bhashini translation response:", JSON.stringify(response.data, null, 2));

    if (response.data.pipelineResponse) {
      for (const task of response.data.pipelineResponse) {
        if (task.taskType === 'translation') {
          return task.output[0].target;
        }
      }
    }
    throw new Error(`Unexpected translation response format: ${JSON.stringify(response.data)}`);
  } catch (error) {
    //console.error("Translation error:", error.message, error.response?.data || "");
    return text; // Return original text on failure
  }
}

// --- AZURE OPEN AI SUMMARIZATION ---
async function summarizeText( modifiedText ) {
  try {
       console.log('Azure OpenAI Input:',modifiedText );   
      const response = await client.chat.completions.create({
        model: modelName,
      messages: [
      { role: "system", content: "You are a helpful assistant that summarizes text concisely.\n Provide a summary of the input text in 100-150 words." },
      { role: "user", content: `Summarize the following text:\n${modifiedText}` }
    ],
      max_tokens: 4096,
      temperature: 1,
       top_p: 1
    });
    return response.choices[0]?.message?.content || "Summary not generated";
  } catch (error) {
    //throw new Error(`Summarization failed: ${error.message}`);
  }
}

// --- AZURE OPEN AI QUESTION ANSWERING ---
async function followQuestion(context, question) {
  try {
     const response = await client.chat.completions.create({
     model: modelName,
       messages: [
          {
    role: "system",
    content: " Answer the question asked if it is related to the document only and reply them in the language they asked in the last questions ",
     role: "user", content: `Context: ${context}\n\nQuestion: ${question}` 
    },
    ],
      max_tokens:4096,
      temperature: 1,
       top_p: 1

    });
    const answer = response.choices[0]?.message?.content || "Answer not found in document";
    return answer.includes("not found") || answer.length > 5 ? answer : "Answer not found in document";
  } catch (error) {
    throw new Error(`Question answering failed: ${error.message}`);
  }
}




// --- EXPRESS ROUTES ---
app.post('/process', async (req, res) => {
  if (!req.files || !req.files.file) {
    return res.status(400).json({ success: false, error: "No file uploaded" });
  }

  const file = req.files.file;
  const targetLang = req.body.language || 'en';
  const filePath = path.join('C:/Users/sriva/OneDrive/Desktop/HTML/fileupload/tmp', `${uuidv4()}${path.extname(file.name)}`);

  try {
    console.log(`Processing file: ${file.name}, size: ${file.size}, targetLang: ${targetLang}`);
    await file.mv(filePath);
    file.path = filePath;
    console.log("Extracting text...");
    const rawText = await extractText(file);
    console.log("Detecting language...");
    const sourceLang = await detectLanguage(rawText);
    console.log(`Source language detected: ${sourceLang}`);
    console.log("Summarizing...");
    let summary = await summarizeText(rawText);

    if (targetLang !== sourceLang) {
      console.log("Translating summary...");
      summary = await translateText(summary, targetLang);
    }

    currentSummary = summary;
    res.json({
      success: true,
      summary,
      sourceLang,
      targetLang
    });
  } catch (error) {
    //console.error("Process error:", error.stack);
     //res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/ask', async (req, res) => {
  const { question } = req.body;

  if (!question) {
    return res.status(400).json({ success: false, error: "Please provide a question" });
  }
  if (!currentSummary) {
    return res.status(400).json({ success: false, error: "Please process a file first" });
  }

  try {
    const answer = await followQuestion(currentSummary, question);
    res.json({ success: true, answer });
  } catch (error) {
    console.error("Ask error:", error.stack);
    res.status(500).json({ success: false, error: error.message });
  }
});

// --- START SERVER ---
const PORT = process.env.PORT || 3001;
app.listen(PORT, '0.0.0.0', async () => {
  console.log(`Server running on port ${PORT}`);
  try {
    ngrokUrl = await ngrok.connect(PORT);
    console.log(" * Public URL:", ngrokUrl);
  } catch (error) {
    console.error('Error starting ngrok:', error);
  }
});