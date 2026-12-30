import { useCallback, useEffect, useState } from 'react'
import { simulate, type Board, type ChallengeInfo } from '../../lib/api/simulate.ts'

export function useBoard() {
  const [tickets, setTickets] = useState<ChallengeInfo[] | null>(null)
  const [board, setBoard] = useState<Board | null>(null)
  const [failed, setFailed] = useState(false)

  const reload = useCallback(() => {
    Promise.all([simulate.challenges(), simulate.board()])
      .then(([c, b]) => {
        setTickets(c.data.items)
        setBoard(b.data)
        setFailed(false)
      })
      .catch(() => setFailed(true))
  }, [])

  useEffect(reload, [reload])

  return { tickets, board, failed, reload }
}
