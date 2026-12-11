import axios from 'axios'
const api = axios.create({baseURL: import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'})
api.interceptors.request.use(c => { const t = localStorage.getItem('token'); if (t) c.headers.Authorization = `Bearer ${t}`; return c })
export const errMsg = e => {
  if (!e.response) return 'مش قادرين نوصل لخادم المنصة. شغّلي الـbackend على 127.0.0.1:8000 ثم حاولي تاني.'
  const d = e.response.data?.detail
  if (Array.isArray(d)) return d.map(x => x.msg.replace('Value error, ', '')).join(' • ')
  return d || 'حصل خطأ، حاول تاني' }
export default api
