// SPDX-FileCopyrightText: 2025-2026 The Increvise Project Contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'node:path'
import {
  getCentralDbPath,
  initializeCentralDatabase,
  getIncreviseDataDir,
  migrateAllWorkspaces,
} from './db/index.js'
import { registerFileIpc } from './ipc/file.js'
import { registerSpacedIpc } from './ipc/spaced.js'
import { registerIncrementalIpc } from './ipc/incremental.js'
import { registerWorkspaceIpc } from './ipc/workspace.js'
import { registerFileWatcherIpc } from './ipc/file-watcher.js'
import { WORKSPACE_MIGRATIONS_DIR } from './db/index.js'

let mainWindow = null

const getMainWindow = () => mainWindow

const createWindow = () => {
  const win = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
    },
  })

  mainWindow = win

  // In dev mode, use the dev server; in production, load the built file
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
    win.webContents.openDevTools()
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(async () => {
  try {
    await initializeCentralDatabase(getIncreviseDataDir())
    await migrateAllWorkspaces(getCentralDbPath())
    console.log('Central database ready')
  } catch (error) {
    console.error('Failed to initialize central database:', error)
  }

  // Register IPC handlers
  registerFileIpc(ipcMain, getCentralDbPath)
  registerSpacedIpc(ipcMain, getCentralDbPath, WORKSPACE_MIGRATIONS_DIR)
  registerIncrementalIpc(ipcMain, getCentralDbPath)
  registerWorkspaceIpc(ipcMain, getCentralDbPath)
  registerFileWatcherIpc(ipcMain, getMainWindow)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
