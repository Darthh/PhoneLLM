# PhoneLLM

**Your models. Your conversation. On your phone.**

A lightweight, mobile-first chat interface for the [Ollama](https://ollama.com/) models running on your computer. Open it in your phone’s browser and chat over your home Wi-Fi, with a familiar dark interface, streaming replies, and conversations that stay in your browser.

No frontend framework, Python packages, or API key required for local models. Running PhoneLLM needs no build step.

<p align="center">
  <img src="docs/welcome.png" width="280" alt="PhoneLLM welcome screen with conversation starters and a rounded message composer">
  &nbsp;&nbsp;
  <img src="docs/chat.png" width="280" alt="PhoneLLM conversation with blue user bubbles and open assistant replies">
</p>

*Screenshots show example conversations using simulated model responses.*

## What you get

- A black canvas, blue message bubbles, and a growing composer inspired by mobile chat apps.
- Streaming responses, a stop button, and retry for the latest response.
- A model picker populated by the models installed in Ollama.
- Multiple conversations with a history sidebar and confirmed deletion.
- Browser-local chat history and a remembered model selection.
- Copy actions, bold text, inline code, and fenced code blocks in assistant replies.
- Conversation starters, connection recovery, and a button to jump to the latest message.
- Responsive phone and desktop layouts, keyboard navigation, reduced-motion support, and mobile safe-area spacing.

## Get started

### 1. Start Ollama

Install [Ollama](https://ollama.com/download) on the computer that will run your models. Open Ollama, then download a local model, for example:

```sh
ollama pull llama3.2
```

You can use another installed text-chat model instead. If Ollama is not already running in the background, start it with `ollama serve`. See the [Ollama quickstart](https://docs.ollama.com/quickstart) for platform-specific setup.

### 2. Start PhoneLLM

Install Python 3.10 or newer, then:

```sh
git clone https://github.com/Darthh/PhoneLLM.git
cd PhoneLLM
python serve.py
```

On Windows, `py serve.py` also works. On macOS or Linux, use `python3 serve.py` if your system does not provide a `python` command.

Keep the terminal open. The server prints a phone URL such as:

```text
On your phone, open:  http://192.168.1.100:8080
```

### 3. Open it on your phone

Connect your phone and computer to the same trusted Wi-Fi network, then open the printed URL in Safari, Chrome, or another current browser. On the computer itself, open [localhost:8080](http://localhost:8080).

If the printed address belongs to a VPN or a virtual network adapter, use your computer’s Wi-Fi IPv4 address instead. On Windows, find it with `ipconfig`.

**Windows firewall:** if the computer can open the page but your phone cannot, run the included helper once from an Administrator PowerShell in the project folder:

```powershell
.\firewall.ps1
```

The helper allows incoming TCP traffic on port `8080` for **Private** networks only. Your home Wi-Fi connection must use the Private network profile. You do not need to expose Ollama’s port or change its CORS configuration.

## Using the app

| Control | What it does |
| --- | --- |
| Model name at the top | Choose an installed Ollama model or refresh the list. |
| Top-left menu | Open saved chats and delete conversations. |
| Top-right compose button | Start a new conversation. |
| Plus in the composer | Pick a conversation starter to edit before sending. |
| Blue arrow | Send your message. On desktop, Enter also sends; Shift+Enter adds a line. On touch keyboards, Return adds a line. |
| Square during a response | Stop receiving the response and keep any text already received. |
| Icons below a reply | Copy its text or retry the latest response. |
| Floating down arrow | Jump back to the latest message after scrolling up. |

Switching chats, starting a new chat, or choosing a model stops any response currently being received. The new model receives the conversation’s existing successful messages as context. Retry replaces the latest assistant response without duplicating your prompt.

## How it works

```text
Phone browser                 Computer
┌──────────────────┐          ┌─────────────────────┐       ┌───────────────────┐
│ PhoneLLM UI      │ ──Wi-Fi─► │ Python server :8080 │ ────► │ Ollama :11434     │
│ Saved chats     │ ◄──────── │ Static files + proxy│ ◄──── │ Local chat model  │
└──────────────────┘          └─────────────────────┘       └───────────────────┘
```

`serve.py` serves the frontend and forwards `/api/*` requests to `http://127.0.0.1:11434`. The browser uses [`GET /api/tags`](https://docs.ollama.com/api/tags) to discover models and [`POST /api/chat`](https://docs.ollama.com/api/chat) to receive newline-delimited JSON. The stream parser handles JSON lines and UTF-8 characters split across network chunks.

The frontend does not load third-party scripts, fonts, or analytics. When you select a local Ollama model, model inference happens on your computer. If you configure a cloud-backed model in Ollama, its provider’s data handling applies.

### Storage and network access

Conversations are saved in `localStorage` on the browser and address you use. They do not sync between devices, browsers, or different URLs. Clearing site data removes them; private browsing or full storage can prevent saving. The app displays a notice if a save fails.

The server listens on all network interfaces and has no authentication or HTTPS. Use it on a trusted private network; do not port-forward it or expose it directly to the internet. Anyone who can reach the server can access its files and Ollama proxy. Stopping a reply cancels the browser request; the upstream model may not stop immediately.

## Project layout

```text
PhoneLLM/
├── index.html       # Accessible app structure and local SVG icons
├── styles.css       # Mobile-first dark interface and responsive layouts
├── app.ts           # Chat state, browser storage, model picker, streaming
├── app.js           # Generated from app.ts; committed so the page runs without a build
├── serve.py         # Standard-library HTTP server and Ollama proxy
├── package.json     # TypeScript tooling for editing the frontend
├── tsconfig.json
├── firewall.ps1     # Optional Windows Private-network firewall rule
├── docs/            # Interface screenshots
└── README.md
```

To change the server port or Ollama address, edit `PORT` or `OLLAMA` in `serve.py`. If you change the port, update the firewall rule too. Interface colors are defined at the top of `styles.css`.

## Troubleshooting

| Problem | Try this |
| --- | --- |
| “Can’t reach Ollama” | Open Ollama on the computer. Check [localhost:11434/api/tags](http://localhost:11434/api/tags), then tap **Try again**. |
| No models listed | Run `ollama pull llama3.2`, then refresh the model picker. |
| Phone cannot open the page | Check both devices are on the same network, the Python server is running, the Wi-Fi address is correct, and the firewall allows port `8080`. Guest Wi-Fi may block communication between devices. |
| Reply stops unexpectedly | Keep the computer awake and connected. Use retry; partial output remains visible. |
| Chats appear missing | Open the same address in the same browser. An IP address change creates a different browser storage origin. |
| Port `8080` is in use | Stop the other server or change `PORT` in `serve.py`. |

## Development checks

The committed `app.js` is compiled from `app.ts`, so PhoneLLM runs with Python alone. To edit the frontend, install Node.js and run these commands from the repository root:

```sh
npm ci           # install the TypeScript compiler
npm test         # type-check without writing files
npm run build    # regenerate app.js
```

Commit the regenerated `app.js` with changes to `app.ts`.

With the server running, open [localhost:8080/#selftest](http://localhost:8080/#selftest) to run the built-in stream parser check. It tests split JSON lines, a split multibyte character, and a final line without a newline. A toast reports the result, and `document.documentElement.dataset.selftest` becomes `passed` or `failed`.

For a UI smoke test: send two messages, stop and retry a reply, change models, reopen a chat after a reload, test copy, cancel and confirm a deletion, and disconnect Ollama to check recovery. Check narrow phone and desktop widths. Actual keyboard behavior and safe-area spacing should also be checked on a physical phone.

PhoneLLM currently supports text chat. Image attachments, voice input, and full Markdown rendering are not implemented.
