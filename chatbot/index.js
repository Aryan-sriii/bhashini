const express = require('express');
const cors = require('cors');
const { HfInference } = require('@huggingface/inference');

require('dotenv').config({ path: 'C:/Users/sriva/OneDrive/Desktop/HTML/ooooooo/.env' });

const app = express();
const port = process.env.PORT || 3003;

// Middleware
app.use(cors());
app.use(express.json());

// Middleware to handle JSON parsing errors
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    console.error('JSON parsing error:', err.message);
    return res.status(400).json({ answer: 'Invalid JSON payload. Please check your request.' });
  }
  next(err);
});

// Initialize Hugging Face
let hf;
try {
  if (!process.env.HUGGINGFACE_API_KEY) {
    throw new Error('HUGGINGFACE_API_KEY is not set in environment variables');
  }
  hf = new HfInference(process.env.HUGGINGFACE_API_KEY);
  console.log('Hugging Face initialized successfully');
} catch (error) {
  console.error('Error initializing Hugging Face:', error.message);
  process.exit(1);
}

// Chat endpoint
app.post('/chat', async (req, res) => {
  const { question } = req.body;
  if (!question) {
    console.log('No question provided');
    return res.status(400).json({ answer: 'Please provide a question.' });
  }

  try {
    console.log('Processing question:', question);
    const response = await hf.chatCompletion({
      model: 'mistralai/Mixtral-8x7B-Instruct-v0.1',
      messages: [
        {
          role: 'system',
          content: 'You are a nyayavaani legal assistant trained in Indian judicial matters. Provide clear, accurate, and concise legal guidance based on Indian laws. If the question is vague, ask for clarification,give them solution in summary and precise to there question,Before answering they are using nyayavaani legal assistant helpline if their query is not clean they can call on our callbot ',
        },
        { role: 'user', content: question },
      ],
      max_tokens: 500,
    
    });
    const answer = response.choices[0].message.content;
    console.log('Hugging Face response:', answer);
    res.json({ answer });
  } catch (error) {
    console.error('Error in /chat endpoint:', error.message, error.response?.data || error);
    res.status(500).json({
      answer: 'Sorry, an error occurred while processing your question.',
      error: error.message,
      details: error.response?.data || 'No additional details available',
    });
  }
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    huggingface: process.env.HUGGINGFACE_API_KEY ? 'configured' : 'missing',
  });
});

// Test Hugging Face endpoint
app.get('/test-huggingface', async (req, res) => {
  try {
    const response = await hf.chatCompletion({
      model: 'mistralai/Mixtral-8x7B-Instruct-v0.1',
      messages: [{ role: 'user', content: 'Test message' }],
      max_tokens: 100,
    });
    res.json({ success: true, response: response.choices[0].message.content });
  } catch (error) {
    console.error('Error in /test-huggingface endpoint:', error.message, error.response?.data || error);
    res.status(500).json({
      success: false,
      error: error.message,
      details: error.response?.data || 'No additional details available',
    });
  }
});

// Start server
app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
  console.log('Hugging Face API Key status:', process.env.HUGGINGFACE_API_KEY ? 'Configured' : 'Missing');
});