function requestLogger(req, res, next) {
    const safeUrl = String(req.url || '').replace(/[\r\n]/g, '').slice(0, 200);
    console.log(`${req.method} ${safeUrl}`);
    next();
}

module.exports = requestLogger;