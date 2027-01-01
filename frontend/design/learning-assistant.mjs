function day(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short' }).format(date);
}

const gameTheory = [
  { title: '收益矩阵', steps: ['标出参与者和各自可选的价格', '在矩阵里读出一组价格对应的双方收益'], goal: '用两家商店的定价决策列出参与者、策略和收益。', reviewTask: '给两家商店各写两个策略，画出四种组合的收益。' },
  { title: '最佳回应', steps: ['固定其中一家商店的价格', '比较另一家商店在两个选项下的收益'], goal: '固定对手的策略，找出自己的最佳选择。', reviewTask: '改变一个收益数字，看看最佳回应会不会改变。' },
  { title: '纳什均衡', steps: ['分别标记双方的最佳回应', '检查交点是否有店家愿意单独改价'], goal: '在同一张矩阵里找到双方都不愿单独改变的结果。', reviewTask: '从一道新题中指出均衡，并解释为什么双方都不愿单独改变。' },
];

function exampleCalendar() {
  return [
    { id: 'example-study', taskId: 'example-study', kind: 'study', date: day(), title: '向量的几何意义', detail: '用箭头解释方向和长度，再用坐标写出同一个向量。', course: '数学与物理基础', slug: 'math-map', completed: false },
    { id: 'example-review', kind: 'review', date: day(), title: '线性变换', detail: '用把方格纸拉长的例子回忆线性变换的性质。', course: '数学与物理基础', slug: 'math-map', completed: false },
  ];
}

export async function learningAssistant({ path, method, request, url, json, state }) {
  state.studyCalendar ??= exampleCalendar();
  state.studyCourses ??= {};
  const session = /^\/api\/learning-assistant\/sessions(?:\/([\da-f-]+|original))?$/.exec(path);
  if (session) {
    const scope = url.searchParams.get('folderId') || '';
    state.assistantSessions ??= {};
    const sessions = state.assistantSessions[scope] ??= {};
    const [, id] = session;
    if (!id) return json(Object.values(sessions).map(({ id, title, updatedAt }) => ({ id, title, updatedAt })));
    if (method === 'GET') return json(sessions[id] ?? null);
    sessions[id] = await request.json();
    return json(null);
  }
  if (path === '/api/learning-assistant/transcribe' && method === 'POST') {
    return json({ text: '我想用两周学习收益矩阵。' });
  }
  const planRoute = /^\/api\/projects\/([^/]+)\/learning-plan$/.exec(path);
  if (planRoute) {
    const slug = planRoute[1];
    const title = state.projects.find(p => p.slug === slug)?.title;
    state.studyPlans ??= {};
    const tasks = state.studyCalendar.filter(event => event.kind === 'study' && event.slug === slug);
    const plan = state.studyPlans[slug] ??= { schemaVersion: 1, updatedAt: '', items: tasks.map(event => ({
      id: event.taskId ?? event.id, topicId: event.topicId, topicTitle: event.title, goal: event.detail,
      scheduledDate: event.date, status: 'planned', addedAt: new Date().toISOString(),
      ...state.studyCourses[slug]?.units.find(unit => unit.title === event.title),
    })) };
    if (method === 'GET') return json(plan);
    if (method === 'PUT') {
      const next = await request.json();
      if (plan.updatedAt !== next.updatedAt) return json({error:'计划已有更新，请重新打开后调整。'},409);
      next.updatedAt = new Date().toISOString();
      state.studyPlans[slug] = next;
      state.studyCalendar = state.studyCalendar.filter(event => event.slug !== slug || event.kind !== 'study');
      for (const item of next.items) {
        const old = tasks.find(event => (event.taskId ?? event.id) === item.id);
        state.studyCalendar.push({id: old?.id ?? slug + '/' + item.id, slug, course: title, kind: 'study',
          taskId: item.id, topicId: item.topicId, title: item.topicTitle, date: item.scheduledDate,
          detail: item.goal, completed: item.status === 'completed' || !!(item.topicId && old?.completed) });
      }
      return json(next);
    }
  }
  if (path === '/api/learning-calendar' && method === 'GET') {
    return json({ today: day(), items: state.studyCalendar });
  }
  if (path === '/api/learning-assistant/attachments' && method === 'POST') {
    const file = (await request.formData()).get('file');
    const kind = file?.type?.startsWith('image/') ? 'image' : file?.type?.startsWith('audio/') ? 'audio' : 'source';
    if (!file) return json({ error: '请选择文件。' }, 400);
    if (kind !== 'source') return json({ name: file.name, text: '预览资料', kind });
    const documentId = crypto.randomUUID();
    const attachment = { name: file.name, text: '', kind, documentId };
    state.studyDocuments ??= {};
    const partial = /^partial[.-]/i.test(file.name);
    const paged = /\.(pdf|pptx?)$/i.test(file.name);
    state.studyDocuments[documentId] = {
      ...attachment, status: 'ready', units: paged ? 12 : 0,
      ...(partial ? { partial: true, unread: paged ? [3, 9] : [] } : {}),
    };
    return json({ ...attachment, status: 'processing' }, 202);
  }
  const studyDocument = /^\/api\/learning-assistant\/attachments\/([^/]+)$/.exec(path);
  if (studyDocument && method === 'GET') {
    const attachment = state.studyDocuments?.[studyDocument[1]];
    return attachment ? json(attachment) : json({ error: '找不到这份资料。' }, 404);
  }
  if (path === '/api/learning-assistant/courses' && method === 'POST') {
    const { course, operationId, folderId } = await request.json();
    const folder = folderId && state.folders.find(item => item.id === folderId);
    if (folderId && !folder) return json({ error: '找不到要规划的目录。' }, 404);
    if (folder?.mapProjectSlug && folder.mapProjectSlug !== 'study-' + operationId) {
      return json({ error: '这个目录已经有课程。' }, 409);
    }
    const slug = 'study-' + operationId;
    const existing = state.studyCourses[slug];
    if (existing) return json({ slug, title: existing.title, planned: existing.units.length });
    state.studyCourses[slug] = course;
    if (folder) folder.mapProjectSlug = slug; else state.folders.push({id: slug, name: course.title, mapProjectSlug: slug, slugOrder: []});
    const now = new Date().toISOString();
    state.projects.unshift({ id: slug, slug, title: course.title, projectType: 'discipline-map', status: 'active',
      layoutVersion: 1, layoutStatus: 'current', overviewAvailable: true, createdAt: now, updatedAt: now });
    state.studyCalendar.push(...course.units.map((unit, index) => ({
      id: slug + '-unit-' + index, taskId: 'unit-' + (index + 1), kind: 'study', date: unit.date, title: unit.title, detail: unit.goal,
      course: course.title, slug, topicId: 'unit-' + (index + 1), completed: false,
    })));
    return json({ slug, title: course.title, planned: course.units.length }, 201);
  }
  const unitRoute = /^\/api\/projects\/([^/]+)\/units\/([^/]+)\/open$/.exec(path);
  if (unitRoute && method === 'POST') {
    const [, courseSlug, topicId] = unitRoute;
    const slug = courseSlug + '-' + topicId;
    const course = state.studyCourses[courseSlug];
    if (!course) return json({ slug: 'math' });
    const unit = course.units[Number(topicId.slice(5)) - 1];
    if (!unit) return json({ error: '找不到这个学习单元。' }, 404);
    if (!state.projects.some(project => project.slug === slug)) {
      const now = new Date().toISOString();
      state.projects.unshift({ id: slug, slug, title: unit.title, projectType: 'system-learning', status: 'active',
        layoutVersion: 1, layoutStatus: 'current', createdAt: now, updatedAt: now });
    }
    const folder = state.folders.find(f => f.mapProjectSlug === courseSlug);
    if (folder && !state.folders.some(f => f.slugOrder.includes(slug))) folder.slugOrder.push(slug);
    return json({ slug, folderId: folder?.id });
  }
  const mapRoute = /^\/api\/projects\/([^/]+)\/(discipline-map|course-summaries)$/.exec(path);
  const course = mapRoute && state.studyCourses[mapRoute[1]];
  if (course && method === 'GET') {
    if (mapRoute[2] === 'course-summaries') return json({ lessons: [] });
    return json({ mapVersionId: 'confirmed', format: 'structured', overviewMarkdown: '',
      topics: { schemaVersion: 1, topics: course.units.map((unit, index) => ({
        id: 'unit-' + (index + 1), title: unit.title, goal: unit.goal, chapterTitle: '学习单元',
      })) },
    });
  }
  if (path === '/api/learning-assistant/settlements' && method === 'POST') return json({});
  if (path !== '/api/learning-assistant' || method !== 'POST') return;
  const { messages, reviewId, reviewStage, assisted, providerId, reasoningEffort } = await request.json();
  if (reasoningEffort && !['low', 'medium', 'high', 'xhigh'].includes(reasoningEffort)) {
    return json({ error: '当前模型不支持该思考强度。' }, 400);
  }
  await new Promise(resolve => setTimeout(resolve, 700));
  const reply = data => json({ ...data, ...(providerId?.startsWith('lwa-cloud:') && {
    creditUsage: { units: 1250, pending: false },
  }) });
  const turns = messages.filter(message => message.role === 'user');
  if (reviewId) {
    const task = state.studyCalendar.find(item => item.id === reviewId);
    const answer = turns.at(-1)?.content.trim() ?? '';
    const linear = reviewId === 'example-review' || task?.title === '线性变换';
    if (reviewStage === 'start') return reply({ reply: linear ? '判断题：线性变换一定把零向量映射到零向量。对还是错？' : '填空题：请写出「' + task.title + '」的一个关键词。' });
    if (reviewStage === 'recall') {
      if (linear && !/^(对|正确|是)/.test(answer)) return reply({ needsPractice: true, reply: '想一想零倍的向量。线性变换能把原点移走吗？请判断“原点保持不变”是否正确。' });
      return reply({ recallPassed: true, reply: linear ? '答对了。请用数乘性质解释为什么。' : task.detail });
    }
    if (linear && !/零|0/.test(answer)) return reply({ needsPractice: true, reply: '试着把数乘中的系数取成零，再解释一次。' });
    task.completed = true;
    task.date = day();
    const group = task.group ?? task.id;
    const next = state.studyCalendar.filter(item => item.group === group && !item.completed);
    if (!next.length) {
      const followUp = { ...task, group, id: task.id + '-next', completed: false };
      next.push(followUp);
      state.studyCalendar.push(followUp);
    }
    let gap = assisted ? 1 : (task.gap ?? 1) * 2;
    let offset = 0;
    for (const item of next) {
      item.gap = gap;
      offset += gap;
      item.date = day(offset);
      gap *= 2;
    }
    return reply({ reply: '你已经解释了关键依据，这轮复习完成了。', completedReview: reviewId });
  }
  if (turns.length === 1) return reply({ reply: '我们可以用两家商店定价串起收益矩阵、最佳回应和纳什均衡。你想用它分析什么？你现在的基础和可学习时间怎样？' });
  return reply({ reply: '我按三个具体问题排了一个方案。你看这个顺序和每天的安排合适吗？',
    course: { title: '博弈论', startDate: day(), weekdays: [0, 1, 2, 3, 4, 5, 6],
      units: gameTheory.map((unit, index) => ({ ...unit, date: day(Math.floor(index / 2)) })) },
  });
}

export function recordPreviewStudyCompletion(state, lessonSlug) {
  const event = state.studyCalendar?.find(item => item.kind === 'study' && !item.completed && lessonSlug === item.slug + '-' + item.topicId);
  if (!event) return;
  event.completed = true;
  const task = state.studyCourses[event.slug]?.units.find(unit => unit.title === event.title);
  for (const space of [1, 3, 7]) {
    state.studyCalendar.push({ ...event, group: event.id, id: event.id + '-review-' + space, kind: 'review', date: day(space), detail: task?.reviewTask, completed: false });
  }
}
