# HestiaCP nginx proxy template (HTTP) for trading-web -> 127.0.0.1:5180.
# Copy to /usr/local/hestia/data/templates/web/nginx/trading-web.tpl (and .stpl).
server {
    listen      %ip%:%proxy_port%;
    server_name %domain_idn% %alias_idn%;

    client_max_body_size 2m;

    location / {
        proxy_pass http://127.0.0.1:5180;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        proxy_read_timeout 120s;
    }

    include %home%/%user%/conf/web/%domain%/nginx.conf_*;
}
