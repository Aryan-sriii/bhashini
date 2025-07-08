const { google } = require('googleapis');
const fs = require('fs');
const express = require('express');

const credentials = {
  client_id: '115589737523-thh6v414q1rqiefio1um0ns37mo2msd0.apps.googleusercontent.com',
  client_secret: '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', // Replace with your client_secret
  redirect_uris: ['http://localhost:3001/oauth2callback']
};

const oAuth2Client = new google.auth.OAuth2(
  credentials.client_id,
  credentials.client_secret,
  credentials.redirect_uris[0]
);

const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

const authUrl = oAuth2Client.generateAuthUrl({
  access_type: 'offline',
  scope: SCOPES,
  prompt: 'consent'
});

console.log('Authorize this app by visiting this URL:', authUrl);

const app = express();

app.get('/oauth2callback', async (req, res) => {
  const code = req.query.code;
  if (!code) {
    console.error('No authorization code received');
    res.status(400).send('No authorization code received');
    return;
  }
  try {
    const { tokens } = await oAuth2Client.getToken(code);
    console.log('Refresh Token:', tokens.refresh_token);
    fs.writeFileSync('refresh_token.txt', tokens.refresh_token);
    res.send('Authorization successful! You can close this window.');
    process.exit();
  } catch (error) {
    console.error('Error retrieving tokens:', error.message);
    res.status(500).send('Error during authorization: ' + error.message);
  }
});

app.listen(3001, () => {
  console.log('Listening on http://localhost:3001');
});