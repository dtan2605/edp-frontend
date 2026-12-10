import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup, configure } from '@testing-library/react'

// Máy chậm hoặc lần chạy đầu (biên dịch) có thể vượt 1 giây mặc định của findBy*: nới ra để không chập chờn.
configure({ asyncUtilTimeout: 4000 })

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

// jsdom chưa có showModal/close cho <dialog>: bù tối thiểu (bẫy focus và Esc do trình duyệt thật lo; ở đây chỉ kiểm hành vi của mã).
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
}
