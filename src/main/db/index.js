// SPDX-FileCopyrightText: 2025-2026 The Increvise Project Contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import path from 'node:path'
import fs from 'node:fs/promises'
import os from 'os'
import Database from 'better-sqlite3'
import electron from 'electron'
import { migrate } from './migration.js'
const { app } = electron
const CATALOG_DB_NAME = 'catalog.sqlite'

const dirname = import.meta.dirname

// In production build, all js files are bundled into one file, located in /out/main, so dirname is /out/main/
// While in dev build, this file remains in the original position, so dirname is /out/main/db/
export const CATALOG_MIGRATIONS_DIR = fs.access(path.join(dirname, 'migration-central'))
  ? path.join(dirname, 'migration-central')
  : path.join(dirname, 'db/migration-central')

export const WORKSPACE_MIGRATIONS_DIR = fs.access(path.join(dirname, 'migration-workspace'))
  ? path.join(dirname, 'migration-workspace')
  : path.join(dirname, 'db/migration-workspace')

// Return XDG_DATA_HOME or default ~/.local/share
export function getXdgDataHome() {
  return process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')
}

// Choose appropriate app data directory based on platform, e.g. database should be stored under %APPDATA%\Increvise
export function getAppDataHome() {
  // try catch used just in case app.getPath fails for some reason
  try {
    if (process.platform === 'linux') {
      return getXdgDataHome()
    } else {
      // if not linux then use app.getPath('appData') to return correct path
      // Windows: %APPDATA%, macOS: ~/Library/Application Support
      return app.getPath('appData')
    }
  } catch {
    return getXdgDataHome()
  }
}

// Return the Increvise data directory path
export function getIncreviseDataDir() {
  if (process.env.INCREVISE_DATA_DIR) return process.env.INCREVISE_DATA_DIR
  const base = getAppDataHome()
  return path.join(base, 'Increvise')
}

// based on the getIncreviseDataDir(), return the central db path
export function getCentralDbPath() {
  return path.join(getIncreviseDataDir(), CATALOG_DB_NAME)
}

export async function initializeCentralDatabase(dataDir) {
  const centralDbPath = path.join(dataDir, CATALOG_DB_NAME)
  await fs.mkdir(getIncreviseDataDir(), { recursive: true })
  console.log('Central database path:', centralDbPath)
  try {
    await migrate(centralDbPath, CATALOG_MIGRATIONS_DIR)
    console.log('Central database initialized successfully')
  } catch (err) {
    console.error('Error creating central database:', err)
    throw err
  }
}

/**
 * Migrate all workspace databases registered in central DB
 */
export async function migrateAllWorkspaces(centralDbPath) {
  try {
    const db = new Database(centralDbPath, { readonly: true })
    const workspaces = db
      .prepare('SELECT library_id, db_path, folder_path FROM workspace_history')
      .all()
    db.close()

    if (workspaces.length === 0) {
      console.log('No workspaces to migrate')
      return
    }

    console.log(`Found ${workspaces.length} workspace(s) to check for migrations`)

    for (const workspace of workspaces) {
      const { library_id, db_path, folder_path } = workspace
      const workspaceName = path.basename(folder_path)

      // Check if database file exists
      try {
        await fs.access(db_path)
      } catch {
        console.log(`[${workspaceName}] Database file not found at ${db_path}, skipping migration`)
        continue
      }

      // Open and migrate workspace database
      try {
        console.log(`[${workspaceName}] Checking migrations...`)
        await migrate(db_path, WORKSPACE_MIGRATIONS_DIR)
      } catch (err) {
        console.error(`[${workspaceName}] Failed to migrate workspace ${library_id}:`, err.message)
        // Continue with other workspaces even if one fails
      }
    }

    console.log('Workspace migration check complete')
  } catch (err) {
    console.error('Error during workspace migration:', err)
    // Don't throw - this shouldn't prevent app from starting
  }
}

// Get workspace database path by library UUID
export async function getWorkspaceDbPath(libraryId, getCentralDbPath) {
  const centralDbPath = getCentralDbPath()
  const db = new Database(centralDbPath, { readonly: true })

  const result = db
    .prepare('SELECT db_path, folder_path FROM workspace_history WHERE library_id = ?')
    .get(libraryId)

  db.close()

  if (result) {
    return {
      found: true,
      dbPath: result.db_path,
      folderPath: result.folder_path,
    }
  } else {
    return { found: false, error: 'Library ID not found in central database' }
  }
}
