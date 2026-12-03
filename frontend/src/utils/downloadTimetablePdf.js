import api from '../api/axios';

async function downloadPdf(path, params) {
  let response;
  try {
    response = await api.get(path, { params, responseType: 'blob' });
  } catch (error) {
    const data = error.response?.data;
    if (data instanceof Blob) {
      const errorText = await data.text();
      try {
        const payload = JSON.parse(errorText);
        throw new Error(payload.message || error.message);
      } catch (parseError) {
        if (!(parseError instanceof SyntaxError)) throw parseError;
      }
    }
    throw new Error(data?.message || error.message);
  }

  const url = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  const contentDisposition = response.headers['content-disposition'] || '';
  const filename = contentDisposition.match(/filename="?([^";]+)"?/i)?.[1] || `Timetable_${new Date().toISOString().slice(0, 10)}.pdf`;
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function downloadTimetablePdf(params = {}) {
  return downloadPdf('/timetable/me/pdf', params);
}

export function downloadAdminTimetablePdf(params = {}) {
  return downloadPdf('/timetable/admin/pdf', params);
}
