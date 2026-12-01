// SPDX-FileCopyrightText: 2025-2026 The Increvise Project Contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Workspace IPC Handlers
import path from 'node:path'
import Database from 'better-sqlite3'

async function recordFolder(folderPath, getCatalogDbPath) {
  const catalogDbPath = getCatalogDbPath()
  const folderName = path.basename(folderPath)
  const dbPath = path.join(folderPath, '.increvise', 'db.sqlite')
  try {
    // Get the library_id from the folder database
    const folderDb = new Database(dbPath, { readonly: true })
    const library = folderDb.prepare('SELECT library_id FROM library').get()
    folderDb.close()

    const libraryId = library.library_id

    const db = new Database(catalogDbPath)
    const stmt = db.prepare(`
        INSERT INTO workspace_history 
        (library_id, folder_path, folder_name, db_path, last_opened, open_count)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, 1)
        ON CONFLICT(library_id) DO UPDATE SET
          folder_path = excluded.folder_path,
          folder_name = excluded.folder_name,
          db_path = excluded.db_path,
          last_opened = CURRENT_TIMESTAMP,
          open_count = open_count + 1
      `)
    stmt.run(libraryId, folderPath, folderName, dbPath)
    db.close()
  } catch (err) {
    console.error(err.stack)
    throw err
  }
}

async function getRecentFolders(limit = 20, getCatalogDbPath) {
  const catalogDbPath = getCatalogDbPath()
  try {
    const db = new Database(catalogDbPath)
    const rows = db
      .prepare(
        `
        SELECT * FROM workspace_history 
        ORDER BY last_opened DESC 
        LIMIT ?
      `
      )
      .all(limit)
    db.close()
    return rows
  } catch (err) {
    console.error(err.stack)
    throw err
  }
}

async function updateWorkspaceStats(folderPath, totalFiles, filesDueToday, getCatalogDbPath) {
  const catalogDbPath = getCatalogDbPath()
  try {
    const db = new Database(catalogDbPath)
    const stmt = db.prepare(`
        UPDATE workspace_history 
        SET total_files = ?, files_due_today = ?
        WHERE folder_path = ?
      `)
    const info = stmt.run(totalFiles, filesDueToday, folderPath)
    db.close()
    return { success: true, changes: info.changes }
  } catch (err) {
    return { success: false, error: err.message }
  }
}

async function removeFolder(folderPath, getCatalogDbPath) {
  const catalogDbPath = getCatalogDbPath()
  try {
    const db = new Database(catalogDbPath)
    const stmt = db.prepare(`
      DELETE FROM workspace_history 
      WHERE folder_path = ?
    `)
    const info = stmt.run(folderPath)
    db.close()
    return { success: true, changes: info.changes }
  } catch (err) {
    return { success: false, error: err.message }
  }
}

export function registerWorkspaceIpc(ipcMain, getCatalogDbPath) {
  ipcMain.handle('record-workspace', async (event, folderPath) =>
    recordFolder(folderPath, getCatalogDbPath)
  )

  ipcMain.handle('get-recent-workspaces', async (event, limit = 20) =>
    getRecentFolders(limit, getCatalogDbPath)
  )

  ipcMain.handle('update-workspace-stats', async (event, folderPath, totalFiles, filesDueToday) =>
    updateWorkspaceStats(folderPath, totalFiles, filesDueToday, getCatalogDbPath)
  )

  ipcMain.handle('remove-workspace', async (event, folderPath) =>
    removeFolder(folderPath, getCatalogDbPath)
  )
}

// Export functions for testing
export {
  recordFolder as recordWorkspace,
  getRecentFolders as getRecentWorkspaces,
  updateWorkspaceStats,
  removeFolder as removeWorkspace,
}
