import { Process } from "@yao/runtime";

/**
 * Mark Canvas Gallery - Backend API
 *
 * Provides CRUD operations for canvas records.
 * All operations are scoped by user/team permissions.
 */

// ==================== Types ====================

interface CanvasRecord {
  id: number;
  canvas_id: string;
  title: string;
  description?: string;
  file_id: string;
  chat_id?: string;
  tags?: string[];
  status: "draft" | "published" | "archived";
  created_at: string;
  updated_at?: string;
}

interface Request {
  method: string;
  url: { path: string; host: string; domain: string; scheme: string };
  query: Record<string, string>;
  params: Record<string, string>;
  payload: Record<string, any>;
  headers: Record<string, string>;
  sid: string;
  theme: string;
  locale: string;
}

interface AuthorizedInfo {
  user_id?: string;
  team_id?: string;
  owner_id?: string;
  scope?: string;
}

declare function Authorized(): AuthorizedInfo | null;

// ==================== Permission Helpers ====================

/**
 * Get user ID from Authorized() info
 */
function getUserID(): string | null {
  const auth = Authorized();
  return auth?.user_id || null;
}

/**
 * Get team ID from Authorized() info
 */
function getTeamID(): string | null {
  const auth = Authorized();
  return auth?.team_id || null;
}

/**
 * Build permission where clauses
 */
function buildPermissionWheres(): any[] {
  const userID = getUserID();
  const teamID = getTeamID();
  const wheres: any[] = [];

  if (teamID) {
    wheres.push({ column: "__yao_team_id", value: teamID });
  } else if (userID) {
    wheres.push({ column: "__yao_team_id", op: "null" });
    wheres.push({ column: "__yao_created_by", value: userID });
  }

  return wheres;
}

// ==================== API Functions ====================

/**
 * Get all canvases for the current user/team
 */
function ApiGetCanvases(request?: Request): CanvasRecord[] {
  const userID = getUserID();
  const teamID = getTeamID();
  const wheres = buildPermissionWheres();

  console.log("ApiGetCanvases called, userID:", userID, "teamID:", teamID);
  console.log("Permission wheres:", JSON.stringify(wheres));

  if (wheres.length === 0) {
    console.warn("No permission wheres, returning empty array");
    return [];
  }

  try {
    const canvases = Process("models.agents.yao.mark.canvas.Get", {
      wheres: [
        ...wheres,
        { column: "status", op: "ne", value: "archived" },
      ],
      orders: [{ column: "created_at", option: "desc" }],
      limit: 200,
    });

    console.log("Canvases fetched:", canvases ? canvases.length : 0, "items");
    return canvases || [];
  } catch (e) {
    console.error("Failed to get canvases:", e);
    return [];
  }
}

/**
 * Delete a canvas by canvas_id
 */
function ApiDeleteCanvas(canvasId: string, request?: Request): boolean {
  const wheres = buildPermissionWheres();

  if (!canvasId || wheres.length === 0) {
    return false;
  }

  try {
    const canvases = Process("models.agents.yao.mark.canvas.Get", {
      wheres: [...wheres, { column: "canvas_id", value: canvasId }],
      limit: 1,
    });

    if (canvases && canvases.length > 0) {
      Process("models.agents.yao.mark.canvas.Delete", canvases[0].id);
      return true;
    }
    return false;
  } catch (e) {
    console.error("Failed to delete canvas:", e);
    return false;
  }
}

/**
 * Claim orphan canvases that have no owner (fix legacy data)
 * This assigns the current user as owner of any unclaimed canvases
 */
function ApiClaimOrphanCanvases(request?: Request): number {
  const userID = getUserID();
  const teamID = getTeamID();

  if (!userID) {
    console.warn("No user ID, cannot claim orphans");
    return 0;
  }

  try {
    // Find canvases with no owner
    const orphans = Process("models.agents.yao.mark.canvas.Get", {
      wheres: [
        { column: "__yao_created_by", op: "null" },
      ],
      limit: 100,
    });

    if (!orphans || orphans.length === 0) {
      return 0;
    }

    console.log(`Found ${orphans.length} orphan canvases, claiming for user ${userID}`);

    let claimed = 0;
    for (const canvas of orphans) {
      try {
        Process("models.agents.yao.mark.canvas.Update", canvas.id, {
          __yao_created_by: userID,
          __yao_updated_by: userID,
          __yao_team_id: teamID || null,
        });
        claimed++;
      } catch (e) {
        console.error(`Failed to claim canvas ${canvas.id}:`, e);
      }
    }

    console.log(`Claimed ${claimed} orphan canvases`);
    return claimed;
  } catch (e) {
    console.error("Failed to claim orphan canvases:", e);
    return 0;
  }
}

/**
 * Update a canvas (title, description, status)
 */
function ApiUpdateCanvas(
  canvasId: string,
  updates: Partial<CanvasRecord>,
  request?: Request
): CanvasRecord | null {
  const userID = getUserID();
  const wheres = buildPermissionWheres();

  if (!userID || !canvasId || wheres.length === 0) {
    return null;
  }

  try {
    const canvases = Process("models.agents.yao.mark.canvas.Get", {
      wheres: [...wheres, { column: "canvas_id", value: canvasId }],
      limit: 1,
    });

    if (canvases && canvases.length > 0) {
      const updateData: any = {
        __yao_updated_by: userID,
      };

      if (updates.title !== undefined) updateData.title = updates.title;
      if (updates.description !== undefined)
        updateData.description = updates.description;
      if (updates.status !== undefined) updateData.status = updates.status;

      Process(
        "models.agents.yao.mark.canvas.Update",
        canvases[0].id,
        updateData
      );
      return Process(
        "models.agents.yao.mark.canvas.Find",
        canvases[0].id,
        {}
      );
    }
    return null;
  } catch (e) {
    console.error("Failed to update canvas:", e);
    return null;
  }
}
