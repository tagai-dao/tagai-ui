// Remove the fragment before importing the wallet SDK or application modules.
const encoded = location.hash.slice(1)
history.replaceState(null, '', location.pathname)
import('./react_app/StudioNutbox.jsx')
  .then(({ mount }) => mount(encoded))
  .catch(() => {
    document.getElementById('review').textContent = '无法加载矿池核对页，请返回 Studio 重试。'
  })
