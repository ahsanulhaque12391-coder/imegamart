# immbd.com on the Hostinger VPS: same stack as the cPanel host (PHP 8.2 + Apache-style .htaccess).
FROM php:8.2-apache
RUN apt-get update \
 && apt-get install -y --no-install-recommends libpng-dev libjpeg62-turbo-dev libwebp-dev libfreetype6-dev libzip-dev \
 && docker-php-ext-configure gd --with-jpeg --with-webp --with-freetype \
 && docker-php-ext-install -j"$(nproc)" gd pdo_mysql mysqli exif zip opcache \
 && a2enmod rewrite headers expires deflate remoteip setenvif \
 && rm -rf /var/lib/apt/lists/*
COPY php.ini /usr/local/etc/php/conf.d/immbd.ini
COPY vhost.conf /etc/apache2/sites-available/000-default.conf
