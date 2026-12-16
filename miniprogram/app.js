/* global App, wx */
App({
  onLaunch() {
    // A new version downloads in the background; offer to restart into it once it is ready.
    if (wx.canIUse("getUpdateManager")) {
      const manager = wx.getUpdateManager();
      manager.onUpdateReady(() => wx.showModal({
        title: "知拾已更新", content: "新版本已经准备好，重启后即可使用。", confirmText: "重启", cancelText: "稍后",
        success: ({ confirm }) => { if (confirm) manager.applyUpdate(); },
      }));
    }
    wx.onNetworkStatusChange(({ isConnected }) => {
      if (!isConnected) wx.showToast({ title: "网络已断开，恢复后再继续", icon: "none" });
    });
  },
});
