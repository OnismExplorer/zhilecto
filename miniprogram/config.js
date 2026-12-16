// Set the HTTPS origin of the Zhilecto website before uploading a release.
// entry: "web" opens the website in a web-view (native pages handle files, WeChat sign-in and
// sharing); "native" opens the native pages instead, for example where web-view is unavailable.
module.exports = { apiOrigin: "", developmentOrigin: "http://127.0.0.1:3000", entry: "web" };
