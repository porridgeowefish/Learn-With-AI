Learn-With-AI is a learning workbench. You can keep materials, questions and practice in the same project, let AI help you understand difficult points, and then check whether you really learned them.

## First time: walk through the complete learning flow

1. **Pick a model.** After signing in you can use the system model; balance and daily check-ins are under "Settings → Personal information". You can also fill in your own API Key under "Model connections", or connect an existing ChatGPT account. Configuring your own connection does not require signing in to Learn-With-AI.
2. **Pick a concrete question.** Open "Learning Methodology" from the sidebar, or tell the learning assistant on the home page what you want to learn and send it the materials you want to read. Try asking: "I can compute derivatives, but I don't understand why they express a rate of change — can you show me an example?"
3. **Ask while you read.** Open the original text under "Attachments" and continue the discussion under "Teacher". When a paragraph is hard, circle or quote it before asking; in the review draft you can also select text to open Ask AI.
4. **Close the material and do a practice.** Open "Review & practice", start from "Practice", answer independently first, then read the feedback. Bring still-unclear points back to the teacher conversation.
5. **Teach it back.** Explain "why derivatives express a rate of change" in your own words and let the teacher ask. Being able to answer counterexamples and state the applicability conditions is usually more useful than reciting the definition.

## What is in the workspace

| Feature | When to use it |
| --- | --- |
| Learning assistant | Discuss learning goals, units and the weekly schedule on the home page; after confirming, open the course catalog in the learning library. |
| Learning calendar | See concretely what to study and review today. After finishing a unit, say "I am done" in the classroom conversation. |
| Materials & teacher | When reading a book, documents or a concept, keep the material and the question in the same project. The teacher can explain, discuss or guide you through the reading by topic. |
| Review draft | After a stretch of study, organize the key points into a draft you can read next time. You can edit it yourself and follow up with Ask AI. |
| Practice | Use questions to expose blind spots; finish, read the feedback, then go back and patch the weak links. |
| Teach-back | Treat the AI as an audience, try to explain the whole story, and fill gaps according to its follow-up questions. |
| Collection | See the treasures discovered during study, and jump back to the corresponding study record. |

## Make the workbench yours

- **Learning preferences**: write long-term preferences, e.g. "examples first, definitions second". Requests that only matter for the current discussion belong in that conversation.
- **Replies, search & memory**: choose the reply style and configure web search and learning memory. Once search is configured, the teacher and the learning assistant retrieve on demand. For online material the teacher uses, going back to the original is still recommended.
- **Model connections**: pick the default learning model; if needed, assign a separate connection for the review draft, practice and more in advanced settings.
- **Storage & data**: view or migrate the local workspace here. Before switching workspaces, confirm where the current materials and conversations live.

You can use "Start the screen guide" above to follow the interface. For your first study session, finish one small question, leave one explanation of your own, then widen the scope.


## Ask the learning assistant to plan in the catalog

Click "+" in the learning library to create a catalog, then open "Create with the learning assistant" inside it. Supplement the goals and the schedule. Reference materials can be "none", or drag materials into the dialog so the assistant plans around them. After confirming, open the course from the original catalog.

## Use Faster Whisper for transcription

Under "Settings → Voice transcription" choose Faster Whisper. Fill in the Python executable that has Faster Whisper installed and the local model directory, then click "Verify and save".

1. Install Faster Whisper in your chosen Python per the official instructions. [Faster Whisper installation](https://github.com/SYSTRAN/faster-whisper#installation)
2. Prepare a complete multilingual CTranslate2 model directory. You can download the small model from the same Python environment and print the directory path. [small model](https://huggingface.co/Systran/faster-whisper-small)

```sh
python -c "from huggingface_hub import snapshot_download; print(snapshot_download('Systran/faster-whisper-small'))"
```

3. Put the printed directory into "Local model directory". Once verification passes, the learning assistant and the teacher will use the chosen engine for the next recording or audio upload. With the model ready, transcription runs offline.
