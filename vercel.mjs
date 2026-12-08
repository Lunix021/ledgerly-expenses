const backend = new URL(process.env.RENDER_API_ORIGIN);
if (backend.protocol !== 'https:' || backend.origin !== process.env.RENDER_API_ORIGIN) {
  throw Error('Set RENDER_API_ORIGIN to the exact HTTPS origin of the Render service.');
}
export const config = {
  framework: 'vite',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  rewrites: [{ source: '/api/:path*', destination: backend.origin+'/api/:path*' }],
  headers: [{source:'/(.*)',headers:[
    {key:'Content-Security-Policy',value:"default-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"},
    {key:'X-Content-Type-Options',value:'nosniff'},
    {key:'Referrer-Policy',value:'no-referrer'},
    {key:'X-Frame-Options',value:'DENY'}
  ]},{source:'/api/:path*',headers:[{key:'Cache-Control',value:'private, no-store'}]}]
};
