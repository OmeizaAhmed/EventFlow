import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import { message } from '../routes'

export function useApiError() {
  const navigate = useNavigate()
  return useCallback((problem: unknown) => {
    if (problem instanceof ApiError && problem.status === 401) {
      void navigate('/login?returnTo=' + encodeURIComponent(location.pathname + location.search))
    }
    return message(problem)
  }, [navigate])
}
