import { Client, Events, GatewayIntentBits } from "discord.js";
import { handleMessageCreate, type MessageHandlerDeps } from "./handler";

export function createDiscordClient(deps: MessageHandlerDeps): Client {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  client.once(Events.ClientReady, (readyClient) => {
    console.log(`[bot] Logged in as ${readyClient.user.tag}`);
  });

  client.on(Events.MessageCreate, (message) => {
    void handleMessageCreate(message, deps);
  });

  return client;
}
