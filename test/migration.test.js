// SPDX-FileCopyrightText: 2025-2026 The Increvise Project Contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Test migration system
import path from 'node:path'
import fs from 'node:fs/promises'
import Database from 'better-sqlite3'

import { migrate } from '../src/main/db/migration.js'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

const testDir = import.meta.dirname
const testDbPath = path.join(testDir, 'test.sqlite')
const testMigrationFolder = path.join(testDir, 'migration')

async function cleanDb(testDir) {
  for await (const file of fs.glob('*.sqlite', { cwd: testDir })) {
    await fs.rm(path.join(testDir, file))
  }
}

describe('creating a new db', () => {
  it('fails when migration folder is empty', async () => {
    await cleanDb(testDir)
    const emptyFolder = path.join(testMigrationFolder, 'empty')
    await fs.rm(emptyFolder, { recursive: true, force: true })
    await fs.mkdir(emptyFolder)
    await assert.rejects(migrate(testDbPath, emptyFolder))
  })
  it('fails version number has duplicated', async () => {
    await cleanDb(testDir)
    const duplicateVersionFolder = path.join(testMigrationFolder, 'duplicate version')
    await assert.rejects(migrate(testDbPath, duplicateVersionFolder))
  })
  it('not creating a backup when creating a new DB', async () => {
    await cleanDb(testDir)
    new Database(testDbPath)
    const folder = path.join(testMigrationFolder, 'migrate to v1')
    await assert.doesNotReject(migrate(testDbPath, folder))
    const files = await fs.readdir(testDir)
    const backupFile = files.find((file) => file.endsWith('backup.sqlite'))
    assert.equal(backupFile, undefined)
  })
})
describe('migrating a db', () => {
  it('does not do anything when the same migrations are run twice', async () => {
    await cleanDb(testDir)
    new Database(testDbPath)
    const folder = path.join(testMigrationFolder, 'migrate to v2')
    await assert.doesNotReject(migrate(testDbPath, folder))
    const buffer1 = await fs.readFile(testDbPath)
    await assert.doesNotReject(migrate(testDbPath, folder))
    const buffer2 = await fs.readFile(testDbPath)
    assert.ok(buffer1.equals(buffer2))
    // Should not create a backup file
    const files = await fs.readdir(testDir)
    const backupFile = files.find((file) => file.endsWith('backup.sqlite'))
    assert.equal(backupFile, undefined)
  })
  it('creates a backup when migrating from existing DB', async () => {
    await cleanDb(testDir)
    new Database(testDbPath)
    const v1Folder = path.join(testMigrationFolder, 'migrate to v1')
    await assert.doesNotReject(migrate(testDbPath, v1Folder))
    const v1Buffer = await fs.readFile(testDbPath)
    const v2Folder = path.join(testMigrationFolder, 'migrate to v2')
    await assert.doesNotReject(migrate(testDbPath, v2Folder))
    const files = await fs.readdir(testDir)
    const backupFile = files.find((file) => file.endsWith('backup.sqlite'))
    const v1BackupBuffer = await fs.readFile(path.join(testDir, backupFile))
    assert.ok(v1Buffer.equals(v1BackupBuffer))
  })
  it('recovers to original state when migration fails', async () => {
    await cleanDb(testDir)
    const v1Folder = path.join(testMigrationFolder, 'migrate to v1')
    await assert.doesNotReject(migrate(testDbPath, v1Folder))
    const v1Buffer = await fs.readFile(testDbPath)
    const v2FolderBad = path.join(testMigrationFolder, 'migrate to v2 bad')
    await assert.rejects(migrate(testDbPath, v2FolderBad))
    const newBuffer = await fs.readFile(testDbPath)
    assert.ok(v1Buffer.equals(newBuffer))
  })
  it('cleans up', async () => {
    await cleanDb(testDir)
  })
})
