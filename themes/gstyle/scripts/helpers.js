'use strict';

hexo.extend.helper.register('post_cover', function (post) {
  if (post.cover) {
    const dir = post.path.replace(/index\.html$/, '');
    return this.url_for(dir + post.cover);
  }
  if (post.hero_image) return this.url_for(post.hero_image);
  const fallback = this.theme && this.theme.default_cover;
  return fallback ? this.url_for(fallback) : '';
});
