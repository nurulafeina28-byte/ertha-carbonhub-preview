'use client';
import { useParams } from 'next/navigation'; import { api } from '@/lib/api'; import { RecordForm } from '@/components/RecordForm'; import { ErrorBox, Spinner, useAsync } from '@/components/ui';
export default function Edit() { const { id } = useParams<{ id: string }>(); const q = useAsync(() => api('GET', '/api/records/' + id), [id]); if (q.loading) return <Spinner />; if (q.error) return <ErrorBox>{q.error}</ErrorBox>; return <RecordForm record={q.data} />; }
