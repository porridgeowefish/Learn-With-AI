<div align="center">

<img src="frontend/public/app-icon.png" width="80" alt="Learn-With-AI app icon" />

# Learn-With-AI

[简体中文](./README.md) · English

**A local-first study workspace for Windows, macOS and Linux.**

Bring your course materials, ask a question, then see if you can explain the answer in your own words. Keep the conversation, review draft and practice questions together on your computer.

[![Release](https://img.shields.io/github/v/release/porridgeowefish/Learn-With-AI)](https://github.com/porridgeowefish/Learn-With-AI/releases/latest)
[![CI](https://github.com/porridgeowefish/Learn-With-AI/actions/workflows/ci.yml/badge.svg)](https://github.com/porridgeowefish/Learn-With-AI/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

**[Download for Windows, macOS and Linux](https://github.com/porridgeowefish/Learn-With-AI/releases/latest)** · [Product website](https://porridgeowefish.github.io/Learn-With-AI/en/) · [Quick start](#quick-start) · [Screenshots](#the-learning-workflow) · [Build from source](#build-from-source)

[Gitee repository](https://gitee.com/szu-andrew/learn-with-ai) · [Gitee releases](https://gitee.com/szu-andrew/learn-with-ai/releases)

</div>

## Quick start

1. **Install the app.** Download the package for your system from [GitHub Releases](https://github.com/porridgeowefish/Learn-With-AI/releases/latest). The table below lists the installer names.
2. **Choose your language.** On first launch, select **English** or **中文**. The interface and AI teaching use the same language. Switch at any time in **Settings → Appearance → Language**. If you see Chinese, open **设置 → 外观 → 界面语言** and select **English**. The app remembers your choice.
3. **Choose a model.** Sign in to use the system model, or go to **Settings → Model connections** to connect a ChatGPT account or an OpenAI- or Anthropic-compatible API. You can use your own connection without a Learn-With-AI account. Available models, limits and costs depend on your provider.
4. **Start small.** Open **Learning Methodology** in the sidebar to explore the included example. For your own topic, tell the **Learning assistant** what you want to understand and attach your notes. Try “I can calculate a derivative. Why does it measure a rate of change? Show me with a position graph.”
5. **Test yourself.** Open **Review & practice** and solve a problem before looking at the answer. Then try **Teach-back** and explain the idea to the teacher.

For a guided tour, open **Settings → Tutorial → Start the screen guide**. Read the [English tutorial](frontend/src/features/settings/tutorial.en.md) for course planning, immersive study and optional offline transcription. Switching the interface language preserves your documents and past conversations. New replies, review articles and practice questions follow the selected language.

### Choose an installer

| System | Package | How to start |
| --- | --- | --- |
| Windows 10/11 x64 or ARM64 | `…-windows-<arch>.msi` | Run the installer. The desktop window uses Microsoft WebView2 Runtime. |
| macOS Intel or Apple Silicon | `…-darwin-<arch>.pkg` or `…-app.tar.gz` | Launch the app to open the local interface in your browser. |
| Debian or Ubuntu | `…-linux-<arch>.deb` | Run `sudo apt install ./package.deb` with the downloaded filename. |
| Other Linux distributions | `…-linux-<arch>-install.tar.gz` | Extract the archive and run `./install.sh`. |

Use `amd64` for x64 or Intel and `arm64` for ARM64 or Apple silicon. The installers include the frontend, backend and document parser. You only need Python if you opt into Faster Whisper. Windows packages are unsigned, so check the download source and the SHA-256 digest on GitHub.

**Updates.** Open **Settings → Updates and about → Check for updates**. Registered Windows MSI installations can update and restart in the app. The updater retrieves the matching Windows package in parts from [Gitee](https://gitee.com/szu-andrew/learn-with-ai/releases). For a manual installation, a portable build, macOS or Linux, download a complete package from [GitHub](https://github.com/porridgeowefish/Learn-With-AI/releases/latest). If you still use v0.8.15 or earlier, install the latest version manually once.

## What can I do with it?

| Goal | Try this |
| --- | --- |
| Plan a course | Share your goal, starting point and available time with the learning assistant. Confirm the plan, open it in **Learning library** and check **Learning calendar** for today’s units. |
| Pick up where you left off | Reopen **Conversation history**, queue a follow-up while the assistant is replying or adjust **Thinking effort** on supported models. |
| Study your own materials | Bring PDFs, slides, documents, spreadsheets or plain text. Use **Attachments** to check the original and **Teacher** to discuss a passage. |
| Explore an idea | Build a subject map, trace prerequisites and ask for examples, equations or interactive diagrams. |
| Keep a formula in view | In the Windows app, use the crop tool in **Teacher** to pin a visible region. Move or resize the card as you read. |
| Review and practise | Generate an editable review draft. Select a passage to ask a follow-up, try a quiz or explain the idea aloud in **Teach-back**. |
| Use your voice | Record or upload audio in the assistant or teacher. Choose system recognition or configure a local Faster Whisper model in **Settings → Voice transcription**. |
| Personalize the workspace | Set your learning preferences, choose a theme and text size, or revisit discoveries in **My collection**. |

### Focus on one session

In **Teacher**, select **Immersive study**. Set a dedicated six-character password the first time, then choose a duration from 1 to 600 minutes. The guide displays the password, so choose one you do not use for an account.

The sidebar and tabs disappear while the conversation stays open. Hover over the timer or focus it with the keyboard to see the time left. Changing the duration restarts the timer. When time is up, the app returns to the regular view. To leave early, open **Unlock guide** and follow the worked example to calculate your exit code. On Windows, **Ctrl+Shift+F** restores the window while the timer continues.

## The learning workflow

**Bring material → map the subject → explore → review → practise → teach it back.**

These screenshots show a Chinese-language preview with sample data about vectors and displacement. They illustrate the workflow. The app also supports English, and live explanations depend on your question and model.

### 1. See where a topic fits

Build a map around a subject or around the recognized text from your materials. Select a topic to add it to a plan or open a learning unit.

![Subject knowledge map with prerequisites, priorities and study actions](docs/images/discipline-map.png)

### 2. Explore ideas with the tutor

Ask for a new example, missing prerequisites or a visual explanation. Supported output includes mathematical notation, Mermaid diagrams, SVG illustrations and interactive HTML. Built-in JSXGraph controls can display 2D functions and rotatable 3D surfaces.

When the teacher breaks a topic into parts, the progress indicator shows where you are in the explanation. Use the optional checks to answer, say you’re unsure or skip a question. You can also type a reply.

![Tutor explains vector addition with Part progress, formulas, an SVG diagram and response choices](docs/images/teacher.png)

![Interactive displacement example with an adjustable slider](docs/images/interactive.png)

The interactive screenshot uses preset HTML in the real renderer, without a model request.

### 3. Review and check your understanding

Keep notes and generate an HTML review from your learning conversations. Select text to annotate it or ask a follow-up with Ask AI. Attempt a quiz before revealing the answers and explanations. In teach-back practice, explain the idea in your own words and ask for feedback.

![Quiz feedback showing correct and incorrect responses](docs/images/practice.png)

![Teach-back conversation about displacement and returning to the starting point](docs/images/feynman.png)

### 4. Manage materials, settings and discoveries

Local OCR can process an entire document in the background, continue after leaving the page, and resume local work after restart. You can inspect progress or cancel. Optional cloud recognition makes per-page provider calls and may incur charges. Verify formulas against the original.

![Material library with whole-document OCR guidance](docs/images/sources.png)

Choose reply length, supported reasoning effort and whether to display the provider's reasoning summary. Once you configure search in **Settings → Replies, search and memory**, both the teacher and the learning assistant can search when needed. Check the linked sources for important details. Learning memory is also off by default. When enabled, it extracts explicit background, goals and preferences from new learner messages. It does not scan past conversations. Saved memories remain manageable after disabling the feature.

![Reply controls, web search and optional learning memory](docs/images/learning-settings.png)

Change storage location or transfer learning records as ZIP. Restart the app after a successful move. Conflicting project names are reported during import.

![Storage location and learning-record import/export](docs/images/workspace-settings.png)

![Treasure collection with filters and discovery records](docs/images/collection.png)

## Data and model boundaries

- Projects, conversations, imported materials, notes and configuration are stored as ordinary local files. Updates and uninstalling preserve learning data.
- You can use your own model connection without signing in to Learn-With-AI. The system model requires sign-in. Live tutoring and generation require a working model connection.
- Local parsing and local OCR do not upload documents. Tutoring, generation, web search, memory extraction and optional cloud recognition send the necessary content to the relevant configured services.
- Model output, quiz answers and OCR can be wrong. Check important claims and formulas against your sources.
- API connection keys are stored in `config.local.json`. Search configuration and learning memory are in `learning-profile.json`. These local files are not encrypted. Do not commit or share them in an issue.

Check **Settings → Storage and data** for the current workspace path. On Windows, closing the window hides it to the tray. Use the tray menu to exit.

## Build from source

Requires Go ≥ 1.26 and Node.js ≥ 20.19.

```bash
git clone https://github.com/porridgeowefish/Learn-With-AI.git
cd Learn-With-AI
npm install --prefix frontend
npm run build
npm run start
```

The source server opens `http://127.0.0.1:8787/`. Development data defaults to the ignored `workspace/` directory. Set `--workspace` or `LWA_WORKSPACE_ROOT` to choose another location. The backend uses Go. The frontend uses React 18, TypeScript and Vite. See the [Chinese guide](./README.md#从源码构建) for development commands.

You can also clone `https://gitee.com/szu-andrew/learn-with-ai.git` and run the same build steps from the `learn-with-ai` directory.

## Feedback and contributions

Thanks to [Yessine Ben Rhouma](https://github.com/YessineBR) for contributing the English interface, language detection and localized desktop messages in [PR #1](https://github.com/porridgeowefish/Learn-With-AI/pull/1).

[Report a bug or suggest an improvement](https://github.com/porridgeowefish/Learn-With-AI/issues). Include the app version, operating system and steps to reproduce the problem and remove keys and private learning content. See [CONTRIBUTING.md](./CONTRIBUTING.md) for the contribution workflow.

The project uses GitHub and Gitee for version management and releases. Maintainer uploads synchronize branches, version tags and release content across both services. You can also report issues on [Gitee](https://gitee.com/szu-andrew/learn-with-ai/issues).

If this workspace helps your learning, a Star makes it easier to find again. A concrete example of what worked or where you got stuck is also welcome.

[MIT](./LICENSE) © 2026 Xiong Minzhe
