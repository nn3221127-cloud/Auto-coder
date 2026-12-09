import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  createFeedbackLesson,
  createMemory,
  createTrainingExample,
  createUserProject,
  deleteMemory,
  deleteProjectFile,
  getOrCreateUser,
  listAuditLogs,
  listChatMessages,
  listFeedbackLessons,
  listMemories,
  listTrainingExamples,
  listUserProjects,
  recordAuditLog,
  saveChatMessage,
  updateTrainingExampleApproval,
  upsertProjectFile,
} from '../db/repository.ts';
import { SEEDED_FEEDBACK, SEEDED_MEMORIES, SEEDED_PROJECTS, SEEDED_TRAINING_EXAMPLES } from '../utils/starterProjects.ts';
import { isValidVirtualPath } from '../utils/types.ts';

const router = Router();

router.use(requireAuth);

async function resolveDbUser(req: AuthRequest) {
  const firebaseUser = req.user!;
  return getOrCreateUser(
    firebaseUser.uid,
    firebaseUser.email || `${firebaseUser.uid}@users.local`,
    firebaseUser.name ?? null
  );
}

// Bootstrap authenticated user workspace (seeds initial projects/memories once for brand-new users)
router.get('/workspace/bootstrap', async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    let userProjects = await listUserProjects(dbUser.id);
    let userMemories = await listMemories(dbUser.id);
    let userFeedback = await listFeedbackLessons(dbUser.id);
    let userTraining = await listTrainingExamples(dbUser.id);

    if (userProjects.length === 0) {
      for (const proj of SEEDED_PROJECTS) {
        await createUserProject(dbUser.id, {
          name: proj.name,
          description: proj.description,
          primaryLanguage: proj.primaryLanguage,
          architectureNotes: proj.architectureNotes,
          files: proj.files,
        });
      }
      userProjects = await listUserProjects(dbUser.id);
    }

    if (userMemories.length === 0) {
      for (const mem of SEEDED_MEMORIES) {
        await createMemory(dbUser.id, {
          category: mem.category,
          title: mem.title,
          content: mem.content,
          language: mem.language,
        });
      }
      userMemories = await listMemories(dbUser.id);
    }

    if (userFeedback.length === 0) {
      for (const fb of SEEDED_FEEDBACK) {
        await createFeedbackLesson(dbUser.id, {
          projectId: userProjects[0]?.id,
          taskSummary: fb.taskSummary,
          outcome: fb.outcome,
          whatWorked: fb.whatWorked,
          whatFailed: fb.whatFailed,
          lesson: fb.lesson,
        });
      }
      userFeedback = await listFeedbackLessons(dbUser.id);
    }

    if (userTraining.length === 0) {
      for (const ex of SEEDED_TRAINING_EXAMPLES) {
        await createTrainingExample(dbUser.id, {
          datasetVersion: ex.datasetVersion,
          prompt: ex.prompt,
          completion: ex.completion,
          language: ex.language,
          evalScore: ex.evalScore,
          approved: ex.approved,
          consentGranted: ex.consentGranted,
        });
      }
      userTraining = await listTrainingExamples(dbUser.id);
    }

    const audits = await listAuditLogs(dbUser.id);

    return res.json({
      user: { id: dbUser.id, uid: dbUser.uid, email: dbUser.email, displayName: dbUser.displayName },
      projects: userProjects,
      memories: userMemories,
      feedbackLessons: userFeedback,
      trainingExamples: userTraining,
      auditLogs: audits,
    });
  } catch (error: unknown) {
    console.error('Bootstrap failed:', error);
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load workspace.' });
  }
});

// Projects
const createProjectSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(400).default(''),
  primaryLanguage: z.string().min(1).max(40).default('typescript'),
  architectureNotes: z.string().max(2000).optional(),
  files: z
    .array(z.object({ path: z.string(), language: z.string(), content: z.string() }))
    .optional(),
});

router.post('/projects', async (req: AuthRequest, res) => {
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid project payload.' });
  }
  try {
    const dbUser = await resolveDbUser(req);
    const created = await createUserProject(dbUser.id, parsed.data);
    await recordAuditLog(dbUser.id, {
      action: 'project.create',
      target: created.name,
      status: 'allowed',
      details: `Created workspace project (${created.primaryLanguage})`,
    });
    return res.status(201).json(created);
  } catch (error: unknown) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create project.' });
  }
});

// Project Files
const upsertFileSchema = z.object({
  path: z.string().min(1).max(200),
  language: z.string().min(1).max(40),
  content: z.string().max(200_000),
});

router.put('/projects/:projectId/files', async (req: AuthRequest, res) => {
  const projectId = Number(req.params.projectId);
  if (!Number.isInteger(projectId) || projectId <= 0) {
    return res.status(400).json({ error: 'Invalid project ID.' });
  }
  const parsed = upsertFileSchema.safeParse(req.body);
  if (!parsed.success || !isValidVirtualPath(parsed.data.path)) {
    return res.status(400).json({ error: 'Invalid file path or payload.' });
  }
  try {
    const dbUser = await resolveDbUser(req);
    const saved = await upsertProjectFile(dbUser.id, projectId, parsed.data);
    if (!saved) {
      return res.status(404).json({ error: 'Project not found.' });
    }
    return res.json(saved);
  } catch (error: unknown) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save file.' });
  }
});

router.delete('/projects/:projectId/files', async (req: AuthRequest, res) => {
  const projectId = Number(req.params.projectId);
  const filePath = typeof req.body?.path === 'string' ? req.body.path : '';
  if (!Number.isInteger(projectId) || projectId <= 0 || !isValidVirtualPath(filePath)) {
    return res.status(400).json({ error: 'Invalid file delete request.' });
  }
  try {
    const dbUser = await resolveDbUser(req);
    const ok = await deleteProjectFile(dbUser.id, projectId, filePath);
    if (!ok) return res.status(404).json({ error: 'Project not found.' });
    await recordAuditLog(dbUser.id, {
      action: 'file.delete',
      target: filePath,
      status: 'allowed',
      details: `Deleted file from project #${projectId}`,
    });
    return res.json({ deleted: true });
  } catch (error: unknown) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to delete file.' });
  }
});

// Chat History
router.get('/projects/:projectId/messages', async (req: AuthRequest, res) => {
  const projectId = Number(req.params.projectId);
  if (!Number.isInteger(projectId) || projectId <= 0) {
    return res.status(400).json({ error: 'Invalid project ID.' });
  }
  try {
    const dbUser = await resolveDbUser(req);
    const msgs = await listChatMessages(dbUser.id, projectId);
    return res.json(msgs);
  } catch (error: unknown) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load messages.' });
  }
});

const chatSaveSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1),
  model: z.string().default('gemini-4-hydrogen'),
  mode: z.string().default('chat'),
  metadataJson: z.string().nullable().optional(),
});

router.post('/projects/:projectId/messages', async (req: AuthRequest, res) => {
  const projectId = Number(req.params.projectId);
  const parsed = chatSaveSchema.safeParse(req.body);
  if (!Number.isInteger(projectId) || projectId <= 0 || !parsed.success) {
    return res.status(400).json({ error: 'Invalid message payload.' });
  }
  try {
    const dbUser = await resolveDbUser(req);
    const saved = await saveChatMessage({
      userId: dbUser.id,
      projectId,
      ...parsed.data,
    });
    return res.status(201).json(saved);
  } catch (error: unknown) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save message.' });
  }
});

// Persistent Memories
const memorySchema = z.object({
  category: z.enum(['preference', 'architecture', 'convention', 'decision', 'solution']),
  title: z.string().min(2).max(120),
  content: z.string().min(4).max(2000),
  language: z.string().max(40).default('general'),
});

router.post('/memories', async (req: AuthRequest, res) => {
  const parsed = memorySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid memory entry.' });
  }
  try {
    const dbUser = await resolveDbUser(req);
    const created = await createMemory(dbUser.id, parsed.data);
    return res.status(201).json(created);
  } catch (error: unknown) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save memory.' });
  }
});

router.delete('/memories/:id', async (req: AuthRequest, res) => {
  const memoryId = Number(req.params.id);
  if (!Number.isInteger(memoryId) || memoryId <= 0) {
    return res.status(400).json({ error: 'Invalid memory ID.' });
  }
  try {
    const dbUser = await resolveDbUser(req);
    await deleteMemory(dbUser.id, memoryId);
    return res.json({ deleted: true });
  } catch (error: unknown) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to delete memory.' });
  }
});

// Feedback Learning
const feedbackSchema = z.object({
  projectId: z.number().int().optional(),
  taskSummary: z.string().min(2).max(200),
  outcome: z.enum(['passed', 'failed', 'corrected']),
  whatWorked: z.string().max(1500).default(''),
  whatFailed: z.string().max(1500).default(''),
  lesson: z.string().min(4).max(1500),
});

router.post('/feedback', async (req: AuthRequest, res) => {
  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid feedback lesson.' });
  }
  try {
    const dbUser = await resolveDbUser(req);
    const created = await createFeedbackLesson(dbUser.id, parsed.data);
    return res.status(201).json(created);
  } catch (error: unknown) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save feedback.' });
  }
});

// Optional Fine-Tuning Dataset Curation (Consent-Gated)
const trainingSchema = z.object({
  datasetVersion: z.string().min(1).max(30).default('v1.0'),
  prompt: z.string().min(4).max(4000),
  completion: z.string().min(4).max(8000),
  language: z.string().max(40).default('typescript'),
  evalScore: z.number().int().min(0).max(100).default(0),
  approved: z.boolean().default(false),
  consentGranted: z.boolean(),
});

router.post('/training', async (req: AuthRequest, res) => {
  const parsed = trainingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid dataset example.' });
  }
  if (!parsed.data.consentGranted) {
    return res.status(403).json({
      error: 'Explicit user consent is required before adding examples to a fine-tuning dataset.',
    });
  }
  try {
    const dbUser = await resolveDbUser(req);
    const created = await createTrainingExample(dbUser.id, parsed.data);
    return res.status(201).json(created);
  } catch (error: unknown) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to store dataset example.' });
  }
});

router.patch('/training/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const approved = Boolean(req.body?.approved);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid example ID.' });
  }
  try {
    const dbUser = await resolveDbUser(req);
    const updated = await updateTrainingExampleApproval(dbUser.id, id, approved);
    if (!updated) return res.status(404).json({ error: 'Example not found.' });
    return res.json(updated);
  } catch (error: unknown) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update example.' });
  }
});

// Audit Log
const auditSchema = z.object({
  action: z.string().min(1).max(80),
  target: z.string().min(1).max(200),
  status: z.enum(['allowed', 'blocked', 'verified', 'error']),
  details: z.string().max(1000).default(''),
});

router.post('/audit', async (req: AuthRequest, res) => {
  const parsed = auditSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid audit payload.' });
  }
  try {
    const dbUser = await resolveDbUser(req);
    const created = await recordAuditLog(dbUser.id, parsed.data);
    return res.status(201).json(created);
  } catch (error: unknown) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to write audit entry.' });
  }
});

export default router;
