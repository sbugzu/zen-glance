const http = require('http');

const server = http.createServer((req, res) => {
    if (req.url === "/") {
        res.writeHead(200, {
            'Content-Security-Policy': "frame-src viewscreen.githubusercontent.com notebooks.githubusercontent.com;",
            'Content-Type': 'text/html'
        });
        res.end(`
            <html><body>
            Top level.
            <iframe src="/child" width="300" height="300"></iframe>
            </body></html>
        `);
    } else if (req.url === "/child") {
        res.writeHead(200);
        res.end("<html><body>Child frame!</body></html>");
    } else {
        res.writeHead(404);
        res.end();
    }
});

server.listen(18080, () => {
    console.log("Listening on 18080");
});
