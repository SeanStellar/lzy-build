enum IpcEvent {
  // handle
  'dialog:showOpenDialog' = 'dialog:showOpenDialog',
  'shell:showItemInFolder' = 'shell:showItemInFolder',
  'shell:openExternal' = 'shell:openExternal',
  'shell:openPath' = 'shell:openPath',
  'shell:trashItem' = 'shell:trashItem',

  // on
  logout = 'logout',

  // theme
  'theme:setTheme' = 'theme:setTheme',
  'theme:getTheme' = 'theme:getTheme',

  // 浏览器下载（通过 Chromium 网络栈绕过蓝奏云下载防护）
  'download:browser' = 'download:browser',
  'download:browser-progress' = 'download:browser-progress',
  'download:browser-cancel' = 'download:browser-cancel',
}

export default IpcEvent
