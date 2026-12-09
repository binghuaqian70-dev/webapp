#!/usr/bin/env node
/**
 * 补导入脚本 - 专门处理10.23数据汇总表part_19.csv（因AI Drive瞬时读取故障导致首次导入失败）
 * 不影响主批量导入脚本的进度文件/统计文件/日志文件
 */

import fs from 'fs';
import path from 'path';

const PRODUCTION_URL = 'https://webapp-csv-import.pages.dev';
const USERNAME = 'admin';
const PASSWORD = 'admin123';
const AI_DRIVE_PATH = '/mnt/aidrive';
const TARGET_FILE = '10.23数据汇总表-utf8_part_19.csv';
const MAX_RETRIES = 3;
const DELAY_BETWEEN_CHUNKS = 600;
const LOG_FILE = './retry_part19.log';

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function log(message, level = 'INFO') {
  const timestamp = new Date().toISOString();
  const logLine = `[${timestamp}] [${level}] ${message}`;
  console.log(logLine);
  try {
    fs.appendFileSync(LOG_FILE, logLine + '\n');
  } catch (e) {}
}

function formatNumber(num) {
  return num.toLocaleString();
}

async function login() {
  const response = await fetch(`${PRODUCTION_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USERNAME, password: PASSWORD })
  });
  if (!response.ok) {
    throw new Error(`登录失败: ${response.status} ${response.statusText}`);
  }
  const data = await response.json();
  return data.token;
}

async function getDbStats(token) {
  const response = await fetch(`${PRODUCTION_URL}/api/products?page=1&pageSize=1`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  if (!response.ok) {
    throw new Error(`获取数据库状态失败: ${response.status}`);
  }
  const data = await response.json();
  return { total: data.pagination?.total || 0 };
}

function splitCsvContent(csvContent, targetChunkSize = 300) {
  const lines = csvContent.split('\n');
  const header = lines[0];
  const dataLines = lines.slice(1).filter(line => line.trim());

  const chunks = [];
  for (let i = 0; i < dataLines.length; i += targetChunkSize) {
    const chunkLines = dataLines.slice(i, i + targetChunkSize);
    chunks.push(header + '\n' + chunkLines.join('\n'));
  }
  return chunks;
}

async function importCsvChunk(filename, chunk, chunkIndex, totalChunks, token, retryCount = 0) {
  try {
    const response = await fetch(`${PRODUCTION_URL}/api/products/import-csv`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ csvData: chunk, filename })
    });

    if (response.status === 429 || response.status >= 500) {
      if (retryCount < MAX_RETRIES) {
        const backoff = 2000 * (retryCount + 1);
        log(`⚠️ 分块 ${chunkIndex + 1} 返回 ${response.status}，${backoff/1000}秒后重试 (${retryCount + 1}/${MAX_RETRIES})`, 'WARN');
        await delay(backoff);
        return importCsvChunk(filename, chunk, chunkIndex, totalChunks, token, retryCount + 1);
      }
    }

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    const result = await response.json();
    return { success: true, result };
  } catch (error) {
    if (retryCount < MAX_RETRIES) {
      const backoff = 2000 * (retryCount + 1);
      log(`⚠️ 分块 ${chunkIndex + 1} 出错: ${error.message}，${backoff/1000}秒后重试 (${retryCount + 1}/${MAX_RETRIES})`, 'WARN');
      await delay(backoff);
      return importCsvChunk(filename, chunk, chunkIndex, totalChunks, token, retryCount + 1);
    }
    return { success: false, error: error.message };
  }
}

async function main() {
  log('🚀 开始补导入 part_19.csv');

  const filePath = path.join(AI_DRIVE_PATH, TARGET_FILE);

  // 检查文件是否存在，带重试（应对AI Drive瞬时抖动）
  let csvContent = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      if (!fs.existsSync(filePath)) {
        throw new Error('文件不存在');
      }
      csvContent = fs.readFileSync(filePath, 'utf8');
      log(`✅ 文件读取成功 (尝试 ${attempt}/5)`);
      break;
    } catch (error) {
      log(`⚠️ 文件读取失败 (尝试 ${attempt}/5): ${error.message}`, 'WARN');
      if (attempt < 5) {
        await delay(3000);
      } else {
        log('❌ 文件读取彻底失败，终止补导入', 'ERROR');
        process.exit(1);
      }
    }
  }

  const lines = csvContent.split('\n').filter(line => line.trim());
  const actualRecords = lines.length - 1;
  log(`📈 实际记录数: ${formatNumber(actualRecords)} 条`);

  const token = await login();
  log('✅ 登录生产环境成功');

  const statsBefore = await getDbStats(token);
  log(`🗄️ 数据库导入前记录数: ${formatNumber(statsBefore.total)}`);

  const chunks = splitCsvContent(csvContent, 300);
  log(`📋 分块完成: ${chunks.length}个数据块`);

  let successChunks = 0;
  let failedChunks = 0;

  for (let i = 0; i < chunks.length; i++) {
    log(`📦 处理分块 ${i + 1}/${chunks.length}`);
    const result = await importCsvChunk(TARGET_FILE, chunks[i], i, chunks.length, token);
    if (result.success) {
      successChunks++;
      log(`   ✅ 分块 ${i + 1} 完成`);
    } else {
      failedChunks++;
      log(`   ❌ 分块 ${i + 1} 失败: ${result.error}`, 'ERROR');
    }

    if (i < chunks.length - 1) {
      await delay(DELAY_BETWEEN_CHUNKS);
    }
  }

  await delay(3000);
  const statsAfter = await getDbStats(token);
  const totalImported = statsAfter.total - statsBefore.total;

  log('\n📊 补导入结果总结:');
  log(`   ✅ 成功分块: ${successChunks}/${chunks.length}`);
  log(`   ❌ 失败分块: ${failedChunks}/${chunks.length}`);
  log(`   📈 新增记录: ${totalImported} 条`);
  log(`   🗄️ 数据库总记录数: ${formatNumber(statsAfter.total)}`);
  log(`   📊 成功率: ${(successChunks/chunks.length*100).toFixed(2)}%`);

  if (failedChunks === 0) {
    log('🎉 part_19.csv 补导入完成！');
  } else {
    log('⚠️ part_19.csv 补导入存在失败分块，请检查日志', 'WARN');
  }
}

main().catch(error => {
  log(`❌ 补导入过程发生严重错误: ${error.message}`, 'ERROR');
  console.error(error);
  process.exit(1);
});
