import {BrowserWindow, ipcMain, IpcMainInvokeEvent, session} from 'electron'

import {safeUserAgent} from './util'

// 与 src/common/IpcEvent.ts 保持一致（主进程不引用 src/common，避免 tsc 输出目录结构变化）
const DOWNLOAD_BROWSER = 'download:browser'
const DOWNLOAD_BROWSER_PROGRESS = 'download:browser-progress'
const DOWNLOAD_BROWSER_CANCEL = 'download:browser-cancel'

interface Job {
  win: BrowserWindow
  item: Electron.DownloadItem | null
  cancelled: boolean
}

export interface BrowserDownloadOptions {
  id: string
  url: string
  savePath: string
}

const jobs = new Map<string, Job>()

export function installBrowserDownload() {
  ipcMain.handle(DOWNLOAD_BROWSER, (event, options: BrowserDownloadOptions) => startBrowserDownload(event, options))

  ipcMain.on(DOWNLOAD_BROWSER_CANCEL, (_event, id: string) => {
    const job = jobs.get(id)
    if (!job) return
    job.cancelled = true
    try {
      job.item?.cancel()
    } catch (e) {}
    try {
      if (!job.win.isDestroyed()) job.win.destroy()
    } catch (e) {}
  })
}

/**
 * 蓝奏云直链现在先返回 WAF JS 挑战页（acw_sc__v2），需要浏览器执行 JS 后才能拿到文件。
 * 这里用隐藏窗口走 Chromium 网络栈完成挑战并触发真实下载，再用 will-download 接管保存。
 */
function startBrowserDownload(event: IpcMainInvokeEvent, options: BrowserDownloadOptions) {
  return new Promise<{state: string}>((resolve, reject) => {
    const {id, url, savePath} = options
    const ses = session.fromPartition(`browser-download-${id}`)
    ses.setUserAgent(safeUserAgent(session.defaultSession.getUserAgent()))

    const win = new BrowserWindow({
      show: false,
      width: 400,
      height: 300,
      webPreferences: {
        session: ses,
        webSecurity: false,
      },
    })

    const job: Job = {win, item: null, cancelled: false}
    jobs.set(id, job)

    let settled = false
    let timer: NodeJS.Timeout

    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      jobs.delete(id)
      ses.clearStorageData().catch(() => {})
      try {
        if (!win.isDestroyed()) win.destroy()
      } catch (e) {}
      fn()
    }

    const sendProgress = (received: number, total: number) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send(DOWNLOAD_BROWSER_PROGRESS, {id, received, total})
      }
    }

    ses.on('will-download', (_e, item) => {
      job.item = item
      try {
        item.setSavePath(savePath)
      } catch (e) {
        try {
          item.cancel()
        } catch (e2) {}
        finish(() => reject(new Error('设置保存路径失败')))
        return
      }

      item.on('updated', (_e2, state) => {
        if (state === 'progressing') {
          sendProgress(item.getReceivedBytes(), item.getTotalBytes())
        }
      })

      item.once('done', (_e2, state) => {
        if (state === 'completed') {
          sendProgress(item.getReceivedBytes(), item.getTotalBytes())
          finish(() => resolve({state}))
        } else if (job.cancelled || state === 'cancelled') {
          finish(() => reject(new Error('已取消')))
        } else {
          finish(() => reject(new Error(state === 'interrupted' ? '下载中断，请重试' : '下载失败')))
        }
      })
    })

    // 挑战/验证页面处理超过 90 秒视为失败
    timer = setTimeout(() => {
      if (!job.item && !job.cancelled) {
        finish(() => reject(new Error('获取下载地址超时，请重试')))
      }
    }, 90000)

    win.loadURL(url).catch(() => {
      // 验证通过后导航会被文件下载中断（ERR_ABORTED），属正常情况
      if (!job.item && !job.cancelled) {
        setTimeout(() => {
          if (!job.item && !job.cancelled) {
            finish(() => reject(new Error('无法获取下载文件，请重试')))
          }
        }, 5000)
      }
    })
  })
}
