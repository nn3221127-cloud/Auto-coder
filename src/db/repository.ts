import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  chatMessages,
  feedbackLessons,
  memories,
  projectFiles,
  projects,
  trainingExamples,
  users,
} from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName ?? null,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Unable to synchronize user profile.', { cause: error });
  }
}

export async function listUserProjects(userId: number) {
  try {
    const userProjects = await db
      .select()
      .from(projects)
      .where(eq(projects.userId, userId))
      .orderBy(desc(projects.updatedAt));

    const results = [];
    for (const proj of userProjects) {
      const files = await db
        .select()
        .from(projectFiles)
        .where(eq(projectFiles.projectId, proj.id));
      results.push({ ...proj, files });
    }
    return results;
  } catch (error) {
    console.error('Database query failed in listUserProjects:', error);
    throw new Error('Failed to load workspace projects.', { cause: error });
  }
}

export async function createUserProject(
  userId: number,
  input: {
    name: string;
    description: string;
    primaryLanguage: string;
    architectureNotes?: string;
    files?: Array<{ path: string; language: string; content: string }>;
  }
) {
  try {
    const [created] = await db
      .insert(projects)
      .values({
        userId,
        name: input.name,
        description: input.description,
        primaryLanguage: input.primaryLanguage,
        architectureNotes: input.architectureNotes ?? '',
      })
      .returning();

    const insertedFiles = [];
    if (input.files && input.files.length > 0) {
      for (const file of input.files) {
        const [f] = await db
          .insert(projectFiles)
          .values({
            projectId: created.id,
            path: file.path,
            language: file.language,
            content: file.content,
          })
          .returning();
        insertedFiles.push(f);
      }
    }

    return { ...created, files: insertedFiles };
  } catch (error) {
    console.error('Database query failed in createUserProject:', error);
    throw new Error('Failed to create project.', { cause: error });
  }
}

export async function upsertProjectFile(
  userId: number,
  projectId: number,
  file: { path: string; language: string; content: string }
) {
  try {
    const [ownerProject] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)));

    if (!ownerProject) {
      return null;
    }

    const existing = await db
      .select()
      .from(projectFiles)
      .where(and(eq(projectFiles.projectId, projectId), eq(projectFiles.path, file.path)));

    if (existing.length > 0) {
      const [updated] = await db
        .update(projectFiles)
        .set({
          language: file.language,
          content: file.content,
          updatedAt: new Date(),
        })
        .where(eq(projectFiles.id, existing[0].id))
        .returning();

      await db
        .update(projects)
        .set({ updatedAt: new Date() })
        .where(eq(projects.id, projectId));

      return updated;
    }

    const [inserted] = await db
      .insert(projectFiles)
      .values({
        projectId,
        path: file.path,
        language: file.language,
        content: file.content,
      })
      .returning();

    await db
      .update(projects)
      .set({ updatedAt: new Date() })
      .where(eq(projects.id, projectId));

    return inserted;
  } catch (error) {
    console.error('Database query failed in upsertProjectFile:', error);
    throw new Error('Failed to save file.', { cause: error });
  }
}

export async function deleteProjectFile(userId: number, projectId: number, filePath: string) {
  try {
    const [ownerProject] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)));

    if (!ownerProject) {
      return false;
    }

    await db
      .delete(projectFiles)
      .where(and(eq(projectFiles.projectId, projectId), eq(projectFiles.path, filePath)));
    return true;
  } catch (error) {
    console.error('Database query failed in deleteProjectFile:', error);
    throw new Error('Failed to delete file.', { cause: error });
  }
}

export async function listChatMessages(userId: number, projectId: number) {
  try {
    return await db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.userId, userId), eq(chatMessages.projectId, projectId)))
      .orderBy(chatMessages.createdAt);
  } catch (error) {
    console.error('Database query failed in listChatMessages:', error);
    throw new Error('Failed to load conversation history.', { cause: error });
  }
}

export async function saveChatMessage(input: {
  userId: number;
  projectId: number;
  role: string;
  content: string;
  model: string;
  mode: string;
  metadataJson?: string | null;
}) {
  try {
    const [saved] = await db
      .insert(chatMessages)
      .values({
        userId: input.userId,
        projectId: input.projectId,
        role: input.role,
        content: input.content,
        model: input.model,
        mode: input.mode,
        metadataJson: input.metadataJson ?? null,
      })
      .returning();
    return saved;
  } catch (error) {
    console.error('Database query failed in saveChatMessage:', error);
    throw new Error('Failed to store chat message.', { cause: error });
  }
}

export async function listMemories(userId: number) {
  try {
    return await db
      .select()
      .from(memories)
      .where(eq(memories.userId, userId))
      .orderBy(desc(memories.createdAt));
  } catch (error) {
    console.error('Database query failed in listMemories:', error);
    throw new Error('Failed to load persistent memories.', { cause: error });
  }
}

export async function createMemory(
  userId: number,
  input: { category: string; title: string; content: string; language?: string }
) {
  try {
    const [created] = await db
      .insert(memories)
      .values({
        userId,
        category: input.category,
        title: input.title,
        content: input.content,
        language: input.language ?? 'general',
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Database query failed in createMemory:', error);
    throw new Error('Failed to save memory.', { cause: error });
  }
}

export async function deleteMemory(userId: number, memoryId: number) {
  try {
    await db
      .delete(memories)
      .where(and(eq(memories.id, memoryId), eq(memories.userId, userId)));
    return true;
  } catch (error) {
    console.error('Database query failed in deleteMemory:', error);
    throw new Error('Failed to remove memory.', { cause: error });
  }
}

export async function listFeedbackLessons(userId: number) {
  try {
    return await db
      .select()
      .from(feedbackLessons)
      .where(eq(feedbackLessons.userId, userId))
      .orderBy(desc(feedbackLessons.createdAt));
  } catch (error) {
    console.error('Database query failed in listFeedbackLessons:', error);
    throw new Error('Failed to load feedback lessons.', { cause: error });
  }
}

export async function createFeedbackLesson(
  userId: number,
  input: {
    projectId?: number;
    taskSummary: string;
    outcome: string;
    whatWorked: string;
    whatFailed: string;
    lesson: string;
  }
) {
  try {
    const [created] = await db
      .insert(feedbackLessons)
      .values({
        userId,
        projectId: input.projectId ?? null,
        taskSummary: input.taskSummary,
        outcome: input.outcome,
        whatWorked: input.whatWorked,
        whatFailed: input.whatFailed,
        lesson: input.lesson,
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Database query failed in createFeedbackLesson:', error);
    throw new Error('Failed to record feedback lesson.', { cause: error });
  }
}

export async function listTrainingExamples(userId: number) {
  try {
    return await db
      .select()
      .from(trainingExamples)
      .where(eq(trainingExamples.userId, userId))
      .orderBy(desc(trainingExamples.createdAt));
  } catch (error) {
    console.error('Database query failed in listTrainingExamples:', error);
    throw new Error('Failed to load dataset examples.', { cause: error });
  }
}

export async function createTrainingExample(
  userId: number,
  input: {
    datasetVersion: string;
    prompt: string;
    completion: string;
    language: string;
    evalScore: number;
    approved: boolean;
    consentGranted: boolean;
  }
) {
  try {
    const [created] = await db
      .insert(trainingExamples)
      .values({
        userId,
        datasetVersion: input.datasetVersion,
        prompt: input.prompt,
        completion: input.completion,
        language: input.language,
        evalScore: input.evalScore,
        approved: input.approved,
        consentGranted: input.consentGranted,
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Database query failed in createTrainingExample:', error);
    throw new Error('Failed to create training example.', { cause: error });
  }
}

export async function updateTrainingExampleApproval(
  userId: number,
  exampleId: number,
  approved: boolean
) {
  try {
    const [updated] = await db
      .update(trainingExamples)
      .set({ approved })
      .where(and(eq(trainingExamples.id, exampleId), eq(trainingExamples.userId, userId)))
      .returning();
    return updated ?? null;
  } catch (error) {
    console.error('Database query failed in updateTrainingExampleApproval:', error);
    throw new Error('Failed to update training example.', { cause: error });
  }
}

export async function listAuditLogs(userId: number) {
  try {
    return await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.userId, userId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);
  } catch (error) {
    console.error('Database query failed in listAuditLogs:', error);
    throw new Error('Failed to load audit log.', { cause: error });
  }
}

export async function recordAuditLog(
  userId: number,
  input: { action: string; target: string; status: string; details: string }
) {
  try {
    const [created] = await db
      .insert(auditLogs)
      .values({
        userId,
        action: input.action,
        target: input.target,
        status: input.status,
        details: input.details,
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Database query failed in recordAuditLog:', error);
    throw new Error('Failed to record audit entry.', { cause: error });
  }
}
