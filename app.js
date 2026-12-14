App({
  globalData: {
    privacyVisible: false,
  },
  onShow() {
    this.globalData.privacyVisible = false;
  },
  onHide() {
    // Cover open editors and previews without discarding unsaved text.
    getCurrentPages().forEach(page => {
      if (page.resumeProtectedPage) page.setData({privacyCurtain:true,privacyVisible:false});
    });
    this.globalData.privacyVisible = false;
  },
});
