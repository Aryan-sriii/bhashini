import { AzureOpenAI } from "openai";

const endpoint = "https://callbot-openai-resource.openai.azure.com/";
const modelName = "gpt-4o-mini";
const deployment = "gptforcallbot";

export async function main() {

  const apiKey = "2cLs6HuqI22K6Lul7OLlZJYs8gfTcgIYg75ndxDwQbLlNJXBByhJJQQJ99BFAC77bzfXJ3w3AAABACOGXIwN";
  const apiVersion = "2024-04-01-preview";
  const options = { endpoint, apiKey, deployment, apiVersion }

  const client = new AzureOpenAI(options);

  const response = await client.chat.completions.create({
    messages: [
      { role:"system", content: "You are a helpful assistant." },
      { role:"user", content: " am going to Paris?" }
    ],
    max_tokens: 4096,
      temperature: 1,
      top_p: 1,
      model: modelName
  });

  if (response?.error !== undefined && response.status !== "200") {
    throw response.error;
  }
  console.log(response.choices[0].message.content);
}

main().catch((err) => {
  console.error("The sample encountered an error:", err);
});