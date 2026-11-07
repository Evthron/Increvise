import fs from 'node:fs/promises'
import path from 'node:path'
import Database from 'better-sqlite3'

function batchExec(db, stmts) {
  db.transaction((db, stmts) => {
    for (const stmt of stmts) {
      db.exec(stmt)
    }
  })(db, stmts)
}

export async function readMigrationSqlStatements(
  sqlfolderPath,
  currentVersion = 0,
  targetVersion = Number.POSITIVE_INFINITY
) {
  const files = (await fs.readdir(sqlfolderPath)).sort()
  let stmts = []
  let versionPool = Set() // prevent duplicate
  for (const file of files) {
    const version = Number(file.slice(0, 4))
    if (version in versionPool) {
      throw Error('Duplicate version, check SQL file name again')
    }
    if (version > currentVersion && version <= targetVersion) {
      const sqlfilePath = path.join(sqlfolderPath, file)
      const sql = await fs.readFile(sqlfilePath, { encoding: 'utf8' })
      stmts.push(sql)
    }
  }
  return stmts
}

/**
 * Migrate database to latest version
 * @param {string} dbPath - Database file path
 * @param {string} migrationsDir - Migration SQLs folder
 */
export async function migrate(dbPath, migrationsDir) {
  // Check DB version
  const originalDb = new Database(dbPath)
  const originalVersion = originalDb.prepare('PRAGMA user_version').get().user_version
  console.log(`Current version: ${originalVersion}`)

  // Check migration folder
  const files = (await fs.readdir(migrationsDir)).sort()
  if (files.length === 0) {
    throw Error('No migration files available')
  }

  let migrationVersions = new Set() // prevent duplicate migration verison
  let maxMigrationVersion = 0
  for (const file of files) {
    const migrationVersion = Number(file.slice(0, 4))
    if (migrationVersions.has(migrationVersion)) {
      throw Error('Duplicate version, check SQL file name again')
    }
    migrationVersions.add(migrationVersion)
    maxMigrationVersion = Math.max(maxMigrationVersion, migrationVersion)
  }
  if (originalVersion >= maxMigrationVersion) {
    console.log('No pending migrations')
    return
  }

  // Creates backups
  function getBackupDbBasename(basename, version) {
    const timestamp = new Date().toISOString().replace(/[-:.]/g, '').slice(0, -4) + 'Z'
    return `${basename}_v${version}_${timestamp}_backup.sqlite`
  }

  const dbBasename = path.basename(dbPath, path.extname(dbPath))
  const backupDbBasename = getBackupDbBasename(dbBasename, originalVersion)
  const dbDir = path.dirname(dbPath)
  const backupDbPath = path.join(dbDir, backupDbBasename)
  // No need to backup when starting migration from an empty DB
  if (originalVersion !== 0) {
    await originalDb.backup(backupDbPath)
    console.log('Created backup')
  }

  // Runs migrations
  try {
    // Assumptions:
    // If and only if a file's filename starts with a 4-digit verison number, the file content is valid
    // 2. No two files share the same version number
    for (const file of files) {
      const migrationVersion = Number(file.slice(0, 4))
      if (migrationVersion > originalVersion) {
        const migrationFilePath = path.join(migrationsDir, file)
        const migration = await fs.readFile(migrationFilePath, { encoding: 'utf8' })
        originalDb.transaction(() => {
          originalDb.exec(migration)
          originalDb.pragma(`user_version = ${migrationVersion}`)
        })()
        console.log(`Migrated to version ${migrationVersion}`)
      }
    }
  } catch (err) {
    console.log('Migration failed')
    await fs.rm(dbPath, { force: true })
    console.log('Cleaned up broken DB')
    if (originalVersion !== 0) {
      await fs.rename(backupDbPath, dbPath)
      console.log('Recovered DB from backup')
    }
    throw err
  }
}
