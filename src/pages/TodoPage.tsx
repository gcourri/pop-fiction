import { useTodo } from '../lib/todo'
import { TodoList } from '../components/Todo'
import { Spinner } from '../components/ui'

export default function TodoPage() {
  const { items, ready } = useTodo()
  return (
    <div>
      <div className="kicker-label px-0.5 pt-1">À faire</div>
      {ready ? <TodoList items={items} /> : <Spinner />}
    </div>
  )
}
