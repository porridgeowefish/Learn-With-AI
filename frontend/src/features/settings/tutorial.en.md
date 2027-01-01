Learn-With-AI keeps your reading, questions and practice together in one study topic. Work through a difficult idea with the teacher, then check your understanding by solving a problem or explaining it in your own words.

Click **Start the screen guide** above for a tour. Choose English or Chinese at first launch. You can switch later in **Settings → Appearance → Language**. The learning assistant, teacher, new review articles and practice questions follow your choice. Existing materials and conversations stay in their original language.

## Start with one question

1. **Choose a model.** Sign in to use the system model. Check your balance and daily check-in under **Settings → Personal information**. You can also open **Settings → Model connections** and enter your own API key or connect a ChatGPT account. These options work without a Learn-With-AI account.
2. **Ask a specific question.** Open **Learning Methodology** in the sidebar, or tell the **Learning assistant** on the home page what you want to learn and attach your materials. Try asking, “I can calculate a derivative, but why does it measure a rate of change? Can you show me an example?”
3. **Read and follow up.** Open the original document in **Attachments**, then return to **Teacher**. If the book shows a tangent on a position graph, ask, “How does the slope of this line tell me the velocity at that instant?”
4. **Close the book and try a problem.** Open **Review & practice → Practice**. Answer on your own before reading the feedback. Take any remaining questions back to the teacher.
5. **Try Teach-back.** Explain why a derivative measures a rate of change. Answer the teacher’s follow-up questions, then click **I am done, please critique**. Use the feedback to fill in the gaps in your explanation.

## Find your way around

| Feature | When to use it |
| --- | --- |
| Learning assistant | Plan a course around your goals and weekly schedule. Resume a discussion in **Conversation history** or adjust **Thinking effort** for supported models. |
| Learning calendar | See what to study and review today. When you finish a unit, tell the teacher you’ve finished in the classroom conversation. |
| Attachments and Teacher | Keep textbooks, slides and questions in one topic. Ask about a single idea or read through a document together. |
| Review draft | Edit your notes or select a passage and use Ask AI to explore it further. |
| Practice | Try a problem and use the feedback to decide what to revisit. |
| Teach-back | Explain the idea to the teacher and refine your explanation as you answer questions. |
| My collection | Browse treasures you’ve discovered and revisit the study sessions where you found them. |

## Plan a course in a folder

In **Learning library**, click **+** to create a folder. Open the folder and choose **Go to the learning assistant to create one**. Describe your goal, what you already know and how much time you have. Drag in your materials or say you have none. Confirm the plan, then open the course in the same folder and choose a unit.

## Focus with immersive study

Open **Teacher → Immersive study** and choose 1 to 600 minutes. The app generates a six-character mix of letters and digits. The unlock guide shows the original, so there’s no need to memorize it. You can also enter your own original. Avoid using an account password.

- The sidebar and tabs disappear while your conversation stays open. On Windows, the full-screen app stays on top.
- Choose the duration before starting. The countdown is read-only, and refreshing the page keeps the original end time.
- Each 25-minute study period is followed by an optional 5-minute break. The countdown keeps running.
- When the timer runs out, immersive study ends automatically and your conversation stays open. To leave early, open **Unlock guide**, calculate the six-character exit code, then select **Unlock and exit**. Each new session uses different rules and a different code.

## Make the workspace your own

- **Learning preferences** lets you save recurring requests such as “Give me an example before the definition.” Put one-time instructions in the conversation.
- **Replies, search and memory** controls response style, web search and learning memory. Once search is configured, the teacher and assistant can look things up as needed. Check important claims against the original sources.
- **Model connections** lets you choose a default learning model or override it for tasks such as review drafts and practice.
- **Storage and data** shows the location of your local workspace. Check where your documents and conversations are stored before moving it.

## Transcribe audio with Faster Whisper

The teacher and assistant share the speech engine under **Settings → Voice transcription**. You can start with system speech recognition. For local Faster Whisper transcription, follow these steps.

1. Follow the [Faster Whisper installation instructions](https://github.com/SYSTRAN/faster-whisper#installation) in your chosen Python environment.
2. Prepare a complete multilingual CTranslate2 model directory. For example, run this command in the same environment to download the [small model](https://huggingface.co/Systran/faster-whisper-small) and print its directory.

```sh
python -c "from huggingface_hub import snapshot_download; print(snapshot_download('Systran/faster-whisper-small'))"
```

3. Select **Faster Whisper** in **Voice transcription**. Enter the absolute path to the **Python executable** and paste the printed path into **Local model directory**. Click **Verify & save**. After verification, new recordings and audio uploads use the selected model. Transcription works offline once the model is ready.
