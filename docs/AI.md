# Ask Cluzn

```
/ask  ->  POST /api/ai/ask  ->  gateway (worker, 127.0.0.1:8787)  ->  Ollama (127.0.0.1:11434)
              |
              +-> the seven functions in server/tools  ->  chain and database
```

The model picks functions and writes sentences. Which functions exist, what they get, what they answer and whether an answer may be shown is decided in code.

## What happens with a question

1. `server/routes/ai.js` asks the gateway how it is. Offline or still starting is said at once, and no question is counted for it.
2. `server/ai/agent.js` runs at most 6 rounds and 10 calls. Calls of one round run at the same time. The same call twice is answered from memory. All calls of one question read the same block.
3. The input of every call is checked with zod. A bad one goes back to the model once.
4. `server/ai/check.js` finds every number, percentage, date, time and address in the answer and looks for it in the results. A unit has to fit as well. What has no source goes back once. If the second answer still has something without a source, the visitor sees the results themselves.

It checks numbers, not sentences. A small model can put a right number into a wrong sentence, and the page says so.

Text from strangers:

- Names of agents reach the model in quotes, without hidden characters and without the signs that begin a message. They are never a source for a number.
- `cluzn_prepare_transaction` only runs when the amount, line, name or address stands in what the visitor wrote. So a name cannot start a transaction with values of its own.
- A prepared transaction is only a card. The button builds it again from the chain, shows the same summary as the rest of the app, and the wallet asks.

## Run it on Windows

1. Install [Ollama](https://ollama.com/download) and get the model. `qwen3:8b` needs about 7 GB of free memory.

   ```
   ollama pull qwen3:8b
   ```

2. In `.env`: `OLLAMA_URL`, `OLLAMA_MODEL`, `AI_GATEWAY_URL=http://127.0.0.1:8787` and `AI_GATEWAY_SECRET` with 64 hex characters.
3. `npm run worker`. It says `Assistant: ready` when the model has read its instructions, which takes one or two minutes without a graphics card. Until then the page says that Ask Cluzn is starting up.

When the worker stops, it gives the memory back. After a crash Ollama does that by itself within ten minutes. When Ollama is started again, the worker notices it within a minute.

After a reboot: Ollama starts by itself when you sign in to Windows. The worker needs a task. Run this once in PowerShell, in the folder of the project:

```
$act = New-ScheduledTaskAction -Execute (Get-Command node).Source -Argument 'worker/index.js' -WorkingDirectory $PWD
$set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit 0
Register-ScheduledTask -TaskName 'Cluzn worker' -Action $act -Settings $set -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME)
```

`Start-ScheduledTask 'Cluzn worker'` starts it now, `Unregister-ScheduledTask 'Cluzn worker'` takes it away. Do not run `npm run worker` next to it: the port is taken then. A computer that sleeps answers nobody, so turn sleep off under Settings, System, Power.

## Run it on a Linux VPS

```
curl -fsSL https://ollama.com/install.sh | sh
ollama pull qwen3:8b
sudo systemctl enable ollama
```

The installer makes Ollama a service that listens on 127.0.0.1 only. Leave it like that. Then create `/etc/systemd/system/cluzn-worker.service`, with your own user and folder:

```
[Unit]
Description=Cluzn worker
After=network-online.target ollama.service
Wants=network-online.target

[Service]
User=cluzn
WorkingDirectory=/home/cluzn/cluzn
ExecStart=/usr/bin/node worker/index.js
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

```
sudo systemctl daemon-reload
sudo systemctl enable --now cluzn-worker
journalctl -u cluzn-worker -f
```

`chmod 600 .env`, so that only this user can read it. Both services start again after a reboot.

## Reach it from Vercel

The site on Vercel cannot see your computer. A Cloudflare Tunnel connects them without opening a port in your router. You need a domain on Cloudflare.

1. In the Cloudflare dashboard, open Networking, Tunnels and create a tunnel. Choose your system.
2. Run the install command it shows. On Windows that is `cloudflared.exe service install <token>` in a terminal opened as administrator, on Linux `sudo cloudflared service install <token>`. It becomes a service and starts again after a reboot. The token is a secret.
3. Add a route of the type "Published application": a hostname such as `ai.your-domain`, with the service `http://localhost:8787`.
4. On Vercel, set `AI_GATEWAY_URL=https://ai.your-domain` and the same `AI_GATEWAY_SECRET` as in the `.env` of the worker. `OLLAMA_URL` and `OLLAMA_MODEL` stay on the worker.

Publish port 8787 and never 11434: Ollama has no protection of its own. Do not turn on a challenge or Bot Fight Mode for this hostname, because the API cannot solve one.

Both clocks have to be right. A request that is more than 60 seconds old or ahead is refused.

## The gateway

| Rule | |
| --- | --- |
| Signature | HMAC-SHA256 over time, nonce and body, compared in constant time |
| Age | 60 seconds. A nonce counts once |
| Model | Only `OLLAMA_MODEL`. Another model or other options are refused |
| Request | 48 KB and 60 messages |
| Answer | 600 tokens and 90 seconds for each round, not counting the wait |
| Queue | One at a time, 10 may wait. The visitor sees their place |

`GET /health` needs a signature as well and says `ready`, `starting` or `offline`.

## Choose a model

Measured on a laptop without a graphics card (Intel i5-1340P, 16 GB): `qwen3:8b` writes 4 to 5 tokens a second, and an answer takes about half a minute to a minute. Three things keep it that fast: the instructions never change, so Ollama reads them only once; results reach the model as a few short sentences; and it does not think in between.

`OLLAMA_MODEL=qwen3:4b` needs about half of the memory and is faster. Its answers have not been tried here, so ask it a few questions before you switch. A graphics card with 8 GB makes the biggest difference. Another model needs support for tools (`ollama show <model>` lists it).
