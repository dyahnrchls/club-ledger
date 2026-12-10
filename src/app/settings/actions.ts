'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '../../lib/db.ts';
import { attempt, currentActor, type ActionResult } from '../../lib/actor.ts';
import { addHolder, parseSettingsForm, renameHolder, updateSettings, type SettingsField } from '../../lib/settings.ts';

export type SettingsResult = ActionResult & { errors?: Partial<Record<SettingsField, string>> };

export async function saveSettings(input: Partial<Record<SettingsField, string>>): Promise<SettingsResult> {
  const parsed = parseSettingsForm(input);
  if (!parsed.ok) return { errors: parsed.errors };
  return attempt(async () => {
    const result = await updateSettings(prisma, await currentActor(), parsed.data);
    revalidatePath('/', 'layout');
    return result;
  });
}

export async function addAccount(name: string, kind: 'ORGANIZER' | 'CASH'): Promise<ActionResult> {
  return attempt(async () => {
    const { auditId, summary } = await addHolder(prisma, await currentActor(), name, kind === 'CASH' ? 'CASH' : 'ORGANIZER');
    revalidatePath('/', 'layout');
    return { auditId, summary };
  });
}

export async function renameAccount(id: string, name: string): Promise<ActionResult> {
  return attempt(async () => {
    const result = await renameHolder(prisma, await currentActor(), id, name);
    revalidatePath('/', 'layout');
    return result;
  });
}
